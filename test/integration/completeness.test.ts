import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { pageCompleteness, revealStuckContent } from '../../src/capture/page-completeness.js';
import { PRESETS } from '../../src/config/viewports.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let pool: BrowserPool;
beforeAll(async () => {
  fx = await startFixtureServer();
  pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 15_000,
    actionTimeoutMs: 5000,
    guard: {
      scope: { origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false },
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

describe('pageCompleteness', () => {
  it('counts placeholders, skeletons and hidden in-flow content, ignoring overlays and decorations', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await page.goto(`${fx.base}/completeness`);
    expect(await page.evaluate(pageCompleteness, { minPx: 200, maxPageHeight: 16_000 })).toEqual({
      placeholders: 2, // #ph1 (once, despite its empty child) and #ph2; not #bg, not .gone
      skeletons: 1,
      hiddenContent: 1, // #hidden; not the .hover overlay
    });
    expect(await page.evaluate(revealStuckContent, 16_000)).toBe(1);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('#hidden')!).opacity)).toBe('1');
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.hover')!).opacity)).toBe('0');
    await page.close();
  });
});
