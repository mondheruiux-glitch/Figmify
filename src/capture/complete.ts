import type { Page } from 'playwright';
import type { NetworkTracker } from '../browser/network-tracker.js';
import { sleep } from '../util.js';
import {
  installMutationClock,
  mutationAge,
  pageCompleteness,
  revealStuckContent,
  type Completeness,
} from './page-completeness.js';
import { eagerImages, finishAnimations, imagesDecoded } from './page-scripts.js';
import type { ReadyOptions } from './ready.js';

export interface CompleteOptions {
  minPx: number;
  maxPageHeight: number;
  maxMs: number;
  quietMs: number;
  networkQuietMs: number;
}
export interface CompleteResult {
  before: Completeness;
  after: Completeness;
  waitedMs: number;
  exit: 'complete' | 'quiet' | 'deadline';
}

const pending = (c: Completeness) => c.placeholders + c.skeletons;

/**
 * Waits while the page shows empty placeholders or skeletons. Stops as soon as they are gone, when the page has been
 * completely quiet (no DOM change, no request) for `quietMs` (a real spacer, not loading), or at `maxMs`.
 */
export async function waitComplete(
  page: Page,
  tracker: NetworkTracker,
  o: CompleteOptions,
): Promise<CompleteResult> {
  const t0 = Date.now();
  const probe = () => page.evaluate(pageCompleteness, { minPx: o.minPx, maxPageHeight: o.maxPageHeight });
  const before = await probe();
  if (pending(before) === 0 || o.maxMs <= 0) return { before, after: before, waitedMs: 0, exit: 'complete' };

  await page.evaluate(installMutationClock); // quiet time counts from now
  let after = before;
  let exit: CompleteResult['exit'] = 'deadline';
  while (Date.now() - t0 < o.maxMs) {
    await sleep(150);
    after = await probe();
    if (pending(after) === 0) {
      exit = 'complete';
      break;
    }
    if (Math.min(await page.evaluate(mutationAge), tracker.idleMs()) >= o.quietMs) {
      exit = 'quiet';
      break;
    }
  }
  if (pending(after) < pending(before)) {
    // New sections arrived: load their images and end their entrance animations.
    const tail = Math.max(250, Math.min(2000, o.maxMs - (Date.now() - t0)));
    await page.evaluate(eagerImages);
    await tracker.quiet(o.networkQuietMs, tail);
    await page.evaluate(imagesDecoded, tail);
    await page.evaluate(finishAnimations);
  }
  return { before, after, waitedMs: Date.now() - t0, exit };
}

/** Last check right before Figma's script runs: the page may have changed while it waited for a capture ID. */
export async function finalCheck(
  page: Page,
  tracker: NetworkTracker,
  o: ReadyOptions,
): Promise<Completeness> {
  await waitComplete(page, tracker, {
    minPx: o.placeholderMinPx,
    maxPageHeight: o.maxPageHeight,
    maxMs: o.captureRecheckMs,
    quietMs: Math.min(o.contentQuietMs, o.captureRecheckMs),
    networkQuietMs: o.networkQuietMs,
  });
  if (o.revealHidden) await page.evaluate(revealStuckContent, o.maxPageHeight);
  return page.evaluate(pageCompleteness, { minPx: o.placeholderMinPx, maxPageHeight: o.maxPageHeight });
}
