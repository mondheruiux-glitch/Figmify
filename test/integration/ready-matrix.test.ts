import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { NetworkTracker } from '../../src/browser/network-tracker.js';
import { navigate } from '../../src/capture/navigate.js';
import { makeReady } from '../../src/capture/ready.js';
import { ReadySchema } from '../../src/config/schema.js';
import { PRESETS } from '../../src/config/viewports.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let pool: BrowserPool;
const scope = () => ({ origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false });
beforeAll(async () => {
  fx = await startFixtureServer();
  pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 15_000,
    actionTimeoutMs: 5000,
    guard: {
      scope: scope(),
      mutationGuard: 'strict',
      allowPost: [],
      figmaEndpointPrefix: 'http://127.0.0.1:1/',
      blockTrackers: true,
    },
  });
});
afterAll(async () => {
  await pool.close();
  await fx.close();
});

async function ready(path: string, extra: Partial<Parameters<typeof makeReady>[2]> = {}) {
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
  return { page, report };
}

describe('readiness matrix', () => {
  it('slow font: bounded by fontsMaxMs', async () => {
    const { page, report } = await ready('/slow-font');
    expect(report.steps.fonts).toBeLessThan(3500);
    await page.close();
  });
  it('endless polling: bounded by networkMaxMs, warns', async () => {
    const { page, report } = await ready('/polling');
    expect(report.ms).toBeLessThan(12_000);
    expect(report.warnings.join()).toContain('network never went quiet');
    await page.close();
  });
  it('infinite scroll: stops at maxPageHeight', async () => {
    const { page, report } = await ready('/infinite', { maxPageHeight: 6000 });
    expect(report.ms).toBeLessThan(10_000);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.close();
  });
  it('spinner: waits for the ready selector', async () => {
    const { page } = await ready('/spinner', { readySelector: '[data-ready]' });
    expect(await page.locator('[data-ready]').count()).toBe(1);
    await page.close();
  });
  it('IntersectionObserver reveals: every block visible after the lazy pass', async () => {
    const { page } = await ready('/reveal-io');
    const hidden = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll('.io')).filter((e) => getComputedStyle(e).opacity !== '1')
          .length,
    );
    expect(hidden).toBe(0);
    await page.close();
  });
});
