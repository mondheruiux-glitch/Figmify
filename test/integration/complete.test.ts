import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { NetworkTracker } from '../../src/browser/network-tracker.js';
import { navigate } from '../../src/capture/navigate.js';
import { settle } from '../../src/capture/page-scripts.js';
import { makeReady, type ReadyOptions } from '../../src/capture/ready.js';
import { probeViewport } from '../../src/cli/commands/probe.js';
import { buildRunConfig } from '../../src/config/load.js';
import { ReadySchema } from '../../src/config/schema.js';
import { PRESETS } from '../../src/config/viewports.js';
import { createRuntime } from '../../src/runtime.js';
import { startFakeFigma } from '../fixtures/fake-figma.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
const scope = () => ({ origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false });
const pools: BrowserPool[] = [];
const poolWith = (forceIntersecting: boolean) => {
  const p = new BrowserPool({
    headed: false,
    navTimeoutMs: 15_000,
    actionTimeoutMs: 5000,
    ...(forceIntersecting ? { forceIntersecting: { maxPageHeight: 16_000 } } : {}),
    guard: {
      scope: scope(),
      mutationGuard: 'strict',
      allowPost: [],
      figmaEndpointPrefix: 'http://127.0.0.1:1/',
      blockTrackers: true,
    },
  });
  pools.push(p);
  return p;
};
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => {
  for (const p of pools) await p.close();
  await fx.close();
});

const sections = () => {
  const s = Array.from(document.querySelectorAll('section'));
  return {
    empty: s.filter((x) => !x.textContent!.trim()).length,
    invisible: s.filter((x) => x.textContent!.trim() && Number(getComputedStyle(x).opacity) < 0.5).length,
  };
};

async function readyAt(pool: BrowserPool, path: string, extra: Partial<ReadyOptions> = {}) {
  const page = await pool.newPage(PRESETS.desktop!, 'capture');
  const tracker = new NetworkTracker(page);
  await navigate(page, `${fx.base}${path}`, scope(), { timeoutMs: 15_000 });
  const report = await makeReady(page, tracker, {
    ...ReadySchema.parse({}),
    hideSelectors: [],
    maskSelectors: [],
    maxPageHeight: 16_000,
    ...extra,
  });
  await page.evaluate(settle); // what the daemon does right before injecting
  const state = await page.evaluate(sections);
  await page.close();
  return { report, state };
}

describe('complete captures', () => {
  it('waits for sections that mount on a timer with no network', async () => {
    const { state, report } = await readyAt(poolWith(true), '/late-timer');
    expect(state).toEqual({ empty: 0, invisible: 0 });
    expect(report.ms).toBeLessThan(8000);
  });

  it('waits for sections whose code is fetched after the network went quiet', async () => {
    const { state } = await readyAt(poolWith(true), '/late-chunk');
    expect(state).toEqual({ empty: 0, invisible: 0 });
  });

  it('keeps IntersectionObserver reveals visible after scrolling back to the top', async () => {
    const { state } = await readyAt(poolWith(true), '/mirror', { revealHidden: false });
    expect(state).toEqual({ empty: 0, invisible: 0 });
  });

  it('fixes scroll-listener reveals that hide again', async () => {
    const off = await readyAt(poolWith(true), '/scroll-mirror', { revealHidden: false });
    expect(off.state.invisible).toBe(3); // proves the reveal step is what fixes it
    const on = await readyAt(poolWith(true), '/scroll-mirror');
    expect(on.state).toEqual({ empty: 0, invisible: 0 });
  });

  it('does not wait long for a real empty spacer, and reports it', async () => {
    const { report } = await readyAt(poolWith(true), '/spacer');
    expect(report.steps.complete).toBeLessThan(3000);
    expect(report.completeness).toMatchObject({ placeholders: 1, hiddenContent: 0 });
    expect(report.warnings.join(' ')).toContain('LMC-RDY-002');
  });

  it('adds almost nothing on a page that is already complete', async () => {
    const { report } = await readyAt(poolWith(true), '/');
    expect(report.steps.complete).toBeLessThan(300);
    expect(report.completeness).toMatchObject({ placeholders: 0, skeletons: 0 });
  });

  it('probe reports zero placeholders on /late-chunk without touching Figma', async () => {
    const ff = await startFakeFigma();
    const config = buildRunConfig({
      url: `${fx.base}/late-chunk`,
      figma: 'https://www.figma.com/design/0000000000000000000000/probe',
      authorized: true,
      viewports: 'desktop',
    });
    const rt = createRuntime(config, ff.contract);
    try {
      const res = await probeViewport(rt, `${fx.base}/late-chunk`, config.viewports[0]!);
      expect(res.completeness.placeholders).toBe(0);
      expect(ff.submissions).toHaveLength(0);
    } finally {
      await rt.close();
      await ff.close();
    }
  });
});
