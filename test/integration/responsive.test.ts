import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import type { DiscoveredRoute } from '../../src/discover/crawler.js';
import { planResponsive } from '../../src/responsive/planner.js';
import { scopeFromConfig } from '../../src/url/scope.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => fx.close());

const route = (path: string, media: string[] = []): DiscoveredRoute => ({
  canonical: `${fx.base}${path}`,
  fetchUrl: `${fx.base}${path}`,
  depth: 1,
  source: 'link',
  ord: 0,
  template: path,
  status: 200,
  media,
  crossOriginSheets: [],
});

describe('planResponsive', () => {
  it('skips a same-band, same-layout size; keeps sizes across a breakpoint; keeps JS-driven changes', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop,1024x768,900x700',
    });
    const pool = new BrowserPool({
      headed: false,
      navTimeoutMs: 15_000,
      actionTimeoutMs: 5000,
      guard: {
        scope: scopeFromConfig(config),
        mutationGuard: 'strict',
        allowPost: [],
        figmaEndpointPrefix: 'http://127.0.0.1:1/',
        blockTrackers: true,
      },
    });
    try {
      const { skips } = await planResponsive(
        pool,
        [route('/fluid'), route('/pricing', ['(min-width: 1024px)']), route('/js-layout')],
        config,
      );
      const by = (p: string) =>
        skips
          .filter((s) => s.routeCanonical.endsWith(p))
          .map((s) => s.drop)
          .sort();
      expect(by('/fluid')).toEqual(['1024x768', '900x700']);
      expect(by('/pricing')).toEqual(['1024x768']); // 900 is below the 1024 threshold: different band, kept
      expect(by('/js-layout')).toEqual([]); // no CSS breakpoint, but the signature differs
    } finally {
      await pool.close();
    }
  });
});
