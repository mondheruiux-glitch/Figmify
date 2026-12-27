import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { PRESETS } from '../../src/config/viewports.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';
import type { BlockedRequest } from '../../src/browser/guards.js';

let fx: Fixture;
let pool: BrowserPool;
const blocked: BlockedRequest[] = [];

beforeAll(async () => {
  fx = await startFixtureServer();
  pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 15_000,
    actionTimeoutMs: 5000,
    guard: {
      scope: { origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false },
      mutationGuard: 'graphql-read',
      allowPost: [],
      figmaEndpointPrefix: 'http://127.0.0.1:1/capture/',
      blockTrackers: true,
      onBlocked: (b) => blocked.push(b),
    },
  });
});
afterAll(async () => {
  await pool.close();
  await fx.close();
});

describe('guards', () => {
  it('aborts mutations, lets read-only GraphQL through', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await page.goto(`${fx.base}/`);
    await page.waitForTimeout(300);
    const posts = fx.requests.filter((r) => r.method === 'POST');
    expect(posts.map((p) => p.path)).toEqual(['/api/graphql']);
    expect(posts[0]!.body).toContain('query P');
    expect(blocked.map((b) => `${b.method} ${new URL(b.url).pathname}`)).toEqual(
      expect.arrayContaining(['POST /api/mutate', 'POST /api/graphql']),
    );
    await page.close();
  });

  it('blocks main-frame navigation off scope', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await expect(page.goto('https://example.org/')).rejects.toThrow();
    await page.close();
  });

  // A popup's first request has no frame yet. Asking for it used to throw and end the whole program.
  it('guards the first page of a popup, inside the scope and outside it', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await page.goto(`${fx.base}/`);
    const open = async (url: string) => {
      const [popup] = await Promise.all([
        page.context().waitForEvent('page'),
        page.evaluate((u) => void window.open(u), url),
      ]);
      return popup;
    };
    const inside = await open(`${fx.base}/about`);
    await inside.waitForLoadState('load');
    expect(new URL(inside.url()).pathname).toBe('/about');

    await open('https://example.org/popup');
    await expect
      .poll(() => blocked.filter((b) => b.reason === 'off-scope').map((b) => b.url))
      .toContain('https://example.org/popup');
    await page.context().close();
  });

  it('blocks images and fonts in discovery mode only', async () => {
    const before = fx.requests.filter((r) => r.path.startsWith('/img/')).length;
    const page = await pool.newPage(PRESETS.desktop!, 'discover');
    await page.goto(`${fx.base}/`);
    await page.evaluate(() => window.scrollTo(0, 5000));
    await page.waitForTimeout(300);
    expect(fx.requests.filter((r) => r.path.startsWith('/img/')).length).toBe(before);
    await page.close();
  });
});
