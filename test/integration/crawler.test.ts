import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { discover, discoverOptionsFrom } from '../../src/discover/crawler.js';
import { buildRunConfig } from '../../src/config/load.js';
import { scopeFromConfig } from '../../src/url/scope.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => fx.close());

describe('discover', () => {
  it('says how many addresses the visit limit left unopened', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      maxPages: '1',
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
      const r = await discover(pool, discoverOptionsFrom(config));
      expect(r.coverage).toContainEqual(
        expect.objectContaining({
          key: 'discover:visit-limit',
          label: expect.stringMatching(/^\d+ more address/),
          reason: 'budget',
        }),
      );
    } finally {
      await pool.close();
    }
  });

  it('finds linked, sitemap-only and collection routes, and refuses the rest', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      maxDepth: '2',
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
      const r = await discover(pool, discoverOptionsFrom(config));
      const kept = r.routes.filter((x) => !x.skipReason).map((x) => new URL(x.canonical).pathname);
      expect(kept).toEqual(expect.arrayContaining(['/', '/about', '/pricing', '/blog', '/hidden']));
      expect(kept.filter((p) => p.startsWith('/blog/post-'))).toHaveLength(2); // samplesPerTemplate
      expect(r.routes.find((x) => x.canonical.endsWith('/pricing'))?.canonical).toBe(`${fx.base}/pricing`); // utm stripped
      const reasons = Object.fromEntries(r.rejected.map((x) => [new URL(x.url, fx.base).pathname, x.reason]));
      expect(reasons).toMatchObject({
        '/logout': 'destructive',
        '/account/delete': 'destructive',
        '/files/report.pdf': 'binary',
        '/private/secret': 'robots',
      });
      expect(fx.requests.some((q) => q.path === '/logout')).toBe(false);
      expect(r.routes.find((x) => x.canonical.endsWith('/about'))?.title).toBe('About | Shop');
    } finally {
      await pool.close();
    }
  });

  it('finds hash views of a single-page app and skips hash links that change nothing', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/hash-app`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      maxDepth: '2',
    });
    expect(config.scope.hashRouting).toBe('auto');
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
      const r = await discover(pool, discoverOptionsFrom(config));
      const kept = r.routes
        .filter((x) => !x.skipReason && new URL(x.canonical).pathname === '/hash-app')
        .map((x) => new URL(x.canonical).hash);
      expect(kept.sort()).toEqual(['', '#explore/films', '#explore/kids', '#live']);
      expect(r.routes.find((x) => x.canonical.endsWith('#same'))?.skipReason).toBe('same-view');
    } finally {
      await pool.close();
    }
  });
});
