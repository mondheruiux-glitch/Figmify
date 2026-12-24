import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import { discover, discoverOptionsFrom, type DiscoveryResult } from '../../src/discover/crawler.js';
import { PRESETS } from '../../src/config/viewports.js';
import { scopeFromConfig } from '../../src/url/scope.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => fx.close());

function setup(extra: { storageStatePath?: string; clickProbe?: boolean } = {}) {
  const config = buildRunConfig({
    url: `${fx.base}/spa/`,
    figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
    authorized: true,
    maxDepth: '4',
  });
  const opts = discoverOptionsFrom(config, scopeFromConfig(config));
  opts.clickProbe = { ...opts.clickProbe, enabled: extra.clickProbe ?? true };
  opts.useSitemap = false;
  const pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 15_000,
    actionTimeoutMs: 5000,
    ...(extra.storageStatePath ? { storageStatePath: extra.storageStatePath } : {}),
    guard: {
      scope: scopeFromConfig(config),
      mutationGuard: 'strict',
      allowPost: [],
      figmaEndpointPrefix: 'http://127.0.0.1:1/',
      blockTrackers: true,
    },
  });
  return { config, opts, pool };
}

const path = (c: string) => new URL(c).pathname;

describe('hidden screens on the single-page fixture', () => {
  let r: DiscoveryResult;
  let clicks: Array<{ outcome: string; ms: number }>;
  beforeAll(async () => {
    const { opts, pool } = setup();
    clicks = [];
    try {
      r = await discover(pool, opts, { onClick: (e) => clicks.push(e) });
    } finally {
      await pool.close();
    }
  }, 120_000);

  const route = (p: string) => r.routes.find((x) => path(x.canonical) === p);
  const kept = () => r.routes.filter((x) => !x.skipReason);

  it('1, 2, 4: screens behind buttons, a clickable div and a role=link span come from a click, with their path', () => {
    for (const [p, label] of [
      ['/spa/pricing', 'See plans'],
      ['/spa/onboarding', 'Start onboarding'],
      ['/spa/help', 'Help center'],
    ] as const) {
      const x = route(p)!;
      expect(x, p).toBeDefined();
      expect(x.skipReason, p).toBeUndefined();
      expect(x.source, p).toBe('click');
      expect(x.hidden, p).toBe(true);
      expect(x.via, p).toEqual([{ route: `${fx.base}/spa`, click: { key: expect.any(String), label } }]);
    }
  });

  it('3: a route only in the router table is mined, and hidden', () => {
    const x = route('/spa/settings')!;
    expect(x.skipReason).toBeUndefined();
    expect(x.source).toBe('mined');
    expect(x.hidden).toBe(true);
  });

  it('5, 6: views of the same URL become views of Home (a button, and a non-ARIA tab strip)', () => {
    const home = `${fx.base}/spa`;
    const labels = r.views
      .filter((v) => v.canonical === home && v.viewport === undefined)
      .map((v) => v.label);
    expect(labels).toEqual(expect.arrayContaining(['Grid', 'Saved']));
    for (const v of r.views) expect(['view', 'overlay']).toContain(v.kind);
    // two controls that show the same panel make one view
    const hashes = r.views.map((v) => `${v.canonical}|${v.textHash}`);
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it('7: unknown paths show "Page not found" with status 200: one Not found screen, and no other route shows it', () => {
    const nf = kept().filter((x) => x.source === '404');
    expect(nf).toHaveLength(1);
    expect(nf[0]!.status).toBe(200);
    expect(r.hidden.notFound).toBe(1);
    for (const p of ['/spa/ghost', '/spa/old']) {
      expect(route(p)?.skipReason, p).toBe('soft-404');
    }
    expect(r.coverage.filter((c) => c.reason === 'soft-404').map((c) => c.label)).toEqual(
      expect.arrayContaining(['/spa/ghost', '/spa/old']),
    );
  });

  it('8: a route with a parameter and no example is listed as needing one, not guessed', () => {
    expect(route('/spa/team/:id')).toBeUndefined();
    expect(kept().some((x) => path(x.canonical).startsWith('/spa/team'))).toBe(false);
    expect(r.coverage).toContainEqual(
      expect.objectContaining({ label: '/spa/team/:id', status: 'not-captured', reason: 'needs-example' }),
    );
  });

  it('9: the delete route is listed as unsafe and never requested, whether mined or behind the button', () => {
    expect(r.coverage).toContainEqual(
      expect.objectContaining({ label: '/spa/account/delete', status: 'not-captured', reason: 'unsafe' }),
    );
    expect(fx.requests.some((q) => q.path.startsWith('/spa/account/delete'))).toBe(false);
    expect(kept().some((x) => path(x.canonical).includes('delete'))).toBe(false);
  });

  it('counts what was found by how it was found', () => {
    expect(r.hidden).toEqual({ click: 3, mined: 1, views: r.views.length, notFound: 1 });
    expect(r.views.length).toBeGreaterThanOrEqual(2);
  });

  it('no request that changes anything left the browser, and clicks were timed', () => {
    expect(fx.requests.filter((q) => q.method !== 'GET' && q.method !== 'HEAD')).toEqual([]);
    expect(clicks.length).toBeGreaterThan(5);
    expect(clicks.every((c) => c.ms >= 0)).toBe(true);
    // the controls whose names say they change things were not clicked, the one that posts was clicked and its POST aborted
    expect(clicks.some((c) => c.outcome === 'nothing')).toBe(true);
  });
});

describe('what a click changes in the browser stays in the probe', () => {
  it('"Switch user" clears localStorage in its throwaway context; the run\'s own context still has its key', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lmcap-state-'));
    const file = join(dir, 'state.json');
    writeFileSync(
      file,
      JSON.stringify({
        cookies: [],
        origins: [{ origin: fx.base, localStorage: [{ name: 'acme-user', value: 'alex' }] }],
      }),
    );
    const { opts, pool } = setup({ storageStatePath: file });
    const seenInProbe: string[] = [];
    try {
      await discover(pool, opts, { onClick: (e) => seenInProbe.push(e.outcome) });
      const ctx = await pool.context(PRESETS.desktop!, 'discover');
      const state = await ctx.storageState();
      const ls = state.origins.find((o) => o.origin === fx.base)?.localStorage ?? [];
      expect(ls).toContainEqual({ name: 'acme-user', value: 'alex' });
      // the probe did click it (otherwise this test proves nothing): the page it cleared was its own copy
      expect(seenInProbe.length).toBeGreaterThan(5);
    } finally {
      await pool.close();
    }
  }, 120_000);

  it('with the click probe off, none of the click-only screens are found', async () => {
    const { opts, pool } = setup({ clickProbe: false });
    try {
      const r = await discover(pool, opts);
      const kept = r.routes.filter((x) => !x.skipReason).map((x) => path(x.canonical));
      expect(kept).toContain('/spa/settings'); // mining does not need the probe
      expect(r.views).toEqual([]);
      expect(r.hidden.click).toBe(0);
    } finally {
      await pool.close();
    }
  }, 120_000);
});
