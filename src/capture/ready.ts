import type { Page } from 'playwright';
import picomatch from 'picomatch';
import type { NetworkTracker } from '../browser/network-tracker.js';
import type { ReadyConfig, RunConfig } from '../config/schema.js';
import { FREEZE_CSS, hideCss } from './freeze.js';
import { waitComplete } from './complete.js';
import { pageCompleteness, revealStuckContent, type Completeness } from './page-completeness.js';
import { videosReady } from './page-media.js';
import {
  finishAnimations,
  fontsReady,
  imagesDecoded,
  lazyScroll,
  layoutStable,
  maskSelectorsInPage,
  settle,
  settleUnfrozen,
} from './page-scripts.js';

export type ReadyOptions = ReadyConfig & {
  readySelector?: string;
  freeze?: boolean;
  hideSelectors: string[];
  maskSelectors: string[];
  maxPageHeight: number;
};
export interface ReadyReport {
  ms: number;
  steps: Record<string, number>;
  warnings: string[];
  completeness: Completeness;
}

export function readyOptionsFor(c: RunConfig, url: string): ReadyOptions {
  const path = new URL(url).pathname;
  const hit = Object.entries(c.readySelectors).find(([glob]) => picomatch(glob)(path));
  const ov = Object.entries(c.routeOverrides).find(([glob]) => picomatch(glob)(path))?.[1];
  return {
    ...c.ready,
    ...(ov?.ready ?? {}),
    ...(ov?.scrollForLazy !== undefined ? { scrollForLazy: ov.scrollForLazy } : {}),
    ...(ov?.freeze !== undefined ? { freeze: ov.freeze } : {}),
    ...(hit ? { readySelector: hit[1] } : {}),
    hideSelectors: ov?.hideSelectors ?? c.hideSelectors,
    maskSelectors: c.maskSelectors,
    maxPageHeight: ov?.maxPageHeight ?? c.maxPageHeight,
  };
}

export async function makeReady(page: Page, tracker: NetworkTracker, o: ReadyOptions): Promise<ReadyReport> {
  const t0 = Date.now();
  const deadline = t0 + o.maxTotalMs;
  const left = () => Math.max(0, deadline - Date.now());
  const steps: Record<string, number> = {};
  const warnings: string[] = [];
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const s = Date.now();
    try {
      await fn();
    } catch (e) {
      warnings.push(`${name}: ${String(e).slice(0, 120)}`);
    }
    steps[name] = Date.now() - s;
  };

  await step('freeze', async () => {
    if (o.freeze !== false) {
      await page.addStyleTag({ content: FREEZE_CSS + hideCss(o.hideSelectors) });
      await page.evaluate(finishAnimations);
    } else if (o.hideSelectors.length) {
      await page.addStyleTag({ content: hideCss(o.hideSelectors) });
    }
  });
  if (o.readySelector) {
    const sel = o.readySelector;
    await step('selector', () =>
      page.waitForSelector(sel, {
        state: 'visible',
        timeout: Math.max(1, Math.min(o.selectorMaxMs, left())),
      }),
    );
  }
  await step('network', async () => {
    if (!(await tracker.quiet(o.networkQuietMs, Math.min(o.networkMaxMs, left()))))
      warnings.push('network never went quiet');
  });
  await step('fonts', () => page.evaluate(fontsReady, Math.min(o.fontsMaxMs, left())));
  if (o.scrollForLazy) {
    await step('lazy', () => page.evaluate(lazyScroll, { maxHeight: o.maxPageHeight, pauseMs: 60 }));
    await step('network2', () => tracker.quiet(o.networkQuietMs, Math.min(2000, left())));
  }
  await step('images', () => page.evaluate(imagesDecoded, Math.min(o.imagesMaxMs, left())));
  await step('videos', () => page.evaluate(videosReady, Math.min(3000, left())));
  await step('stable', async () => {
    const r = await page.evaluate(layoutStable, {
      quietMs: o.stabilityMs,
      maxMs: Math.min(o.stabilityMaxMs, left()),
    });
    if (r === 'timeout') warnings.push('layout kept moving');
  });
  await step('complete', async () => {
    const r = await waitComplete(page, tracker, {
      minPx: o.placeholderMinPx,
      maxPageHeight: o.maxPageHeight,
      maxMs: Math.min(o.placeholderMaxMs, left()),
      quietMs: o.contentQuietMs,
      networkQuietMs: o.networkQuietMs,
    });
    if (r.exit !== 'complete') warnings.push(`content still loading after ${r.waitedMs} ms (${r.exit})`);
  });
  if (o.maskSelectors.length) await step('mask', () => page.evaluate(maskSelectorsInPage, o.maskSelectors));
  await step('settle', () => page.evaluate(o.freeze !== false ? settle : settleUnfrozen));
  // After settle: scrolling back to the top is what hides scroll-listener reveals again.
  if (o.revealHidden) await step('reveal', () => page.evaluate(revealStuckContent, o.maxPageHeight));
  let completeness: Completeness = { placeholders: 0, skeletons: 0, hiddenContent: 0 };
  await step('check', async () => {
    completeness = await page.evaluate(pageCompleteness, {
      minPx: o.placeholderMinPx,
      maxPageHeight: o.maxPageHeight,
    });
  });
  if (completeness.placeholders || completeness.skeletons || completeness.hiddenContent)
    warnings.push(
      `LMC-RDY-002 placeholders=${completeness.placeholders} skeletons=${completeness.skeletons} hidden=${completeness.hiddenContent}`,
    );
  if (left() === 0) warnings.push('LMC-RDY-001');
  return { ms: Date.now() - t0, steps, warnings, completeness };
}
