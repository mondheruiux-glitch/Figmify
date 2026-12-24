import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AssetCache } from '../../src/browser/asset-cache.js';
import { BrowserPool } from '../../src/browser/pool.js';
import { PRESETS } from '../../src/config/viewports.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => fx.close());

describe('AssetCache', () => {
  it('serves CSS and images from memory to the second screen size', async () => {
    const cache = new AssetCache();
    const pool = new BrowserPool({
      headed: false,
      navTimeoutMs: 15_000,
      actionTimeoutMs: 5000,
      assetCache: cache,
      guard: {
        scope: { origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false },
        mutationGuard: 'strict',
        allowPost: [],
        figmaEndpointPrefix: 'http://127.0.0.1:1/',
        blockTrackers: true,
      },
    });
    try {
      for (const vp of [PRESETS.desktop!, PRESETS.mobile!]) {
        const page = await pool.newPage(vp, 'capture');
        await page.goto(`${fx.base}/`, { waitUntil: 'load' });
        await page.evaluate(() => window.scrollTo(0, 99_999));
        await page.waitForLoadState('networkidle');
        await page.close();
      }
      const served = (p: string) => fx.requests.filter((r) => r.path === p).length;
      expect(served('/site.css')).toBe(1);
      expect(served('/img/below-fold.png')).toBe(1);
      expect(cache.stats().hits).toBeGreaterThanOrEqual(2);
    } finally {
      await pool.close();
    }
  });
});
