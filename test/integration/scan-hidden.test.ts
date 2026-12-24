import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { scan } from '../../src/cli/commands/scan.js';
import type { RunConfig } from '../../src/config/schema.js';
import { Store } from '../../src/store/db.js';
import { buildBlueprint } from '../../src/structure/blueprint.js';
import { buildCoverage } from '../../src/structure/coverage.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let home: string;
beforeAll(async () => {
  fx = await startFixtureServer();
  home = mkdtempSync(join(tmpdir(), 'lmcap-scan-'));
  process.env.LMCAP_HOME = home;
});
afterAll(async () => {
  delete process.env.LMCAP_HOME;
  await fx.close();
});
let out: string[] = [];
beforeEach(() => {
  out = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((c: string | Uint8Array) => {
    out.push(String(c));
    return true;
  });
});
afterEach(() => vi.restoreAllMocks());

describe('lmcap scan on the single-page fixture', () => {
  it('stores how every hidden screen is reached, its views as states at every size, and what was left out', async () => {
    // A scan killed half-way left this run behind: the next scan must start over, not call it finished.
    const before = new Store(join(home, 'lmcap.db'));
    const killed = before.createRun({
      startUrl: `${fx.base}/spa/`,
      fileKey: 'AbCdEfGhIjKlMnOpQrStUv',
      fileUrl: 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Site',
      config: {},
    });
    before.event(killed.id, 'scan.started');
    expect(before.findActiveRun(killed.startUrl, killed.fileKey)?.id).toBe(killed.id);
    before.close();
    await scan([
      '--url',
      `${fx.base}/spa/`,
      '--figma',
      'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Site',
      '--authorized',
      '--include',
      '/spa{,/**}',
    ]);
    const r = JSON.parse(out.join('').trim().split('\n').pop()!) as Record<string, any>;
    expect(r.resumed).toBe(false);
    expect(r.hidden).toMatchObject({ click: 3, mined: 1, notFound: 1 });
    expect(r.hidden.views).toBeGreaterThanOrEqual(2);
    expect(r.notCaptured).toEqual(
      expect.arrayContaining([
        '/spa/team/:id: needs an example URL',
        '/spa/account/delete: not visited (it changes something)',
      ]),
    );
    expect(r.notCaptured.join('\n')).not.toMatch(/ghost|old/); // soft-404s are not screens, so not gaps

    const store = new Store(join(home, 'lmcap.db'));
    try {
      const run = store.latestRun()!;
      const routes = store.listRoutes(run.id, 'keep');
      const byPath = new Map(routes.map((x) => [new URL(x.canonical).pathname, x]));
      expect([...byPath.keys()].sort()).toEqual(
        expect.arrayContaining(['/spa', '/spa/pricing', '/spa/onboarding', '/spa/help', '/spa/settings']),
      );
      const home0 = byPath.get('/spa')!;
      const pricing = byPath.get('/spa/pricing')!;
      expect(pricing).toMatchObject({ source: 'click', hidden: true });
      expect(pricing.via).toEqual([
        { route: home0.id, click: { key: expect.any(String), label: 'See plans' } },
      ]);
      expect(byPath.get('/spa/settings')).toMatchObject({ source: 'mined', hidden: true });
      expect(home0.hidden).toBe(false);
      const nf = routes.find((x) => x.source === '404')!;
      expect(nf.title).toBe('Not found');
      expect(store.listRoutes(run.id, 'skipped').filter((x) => x.skipReason === 'soft-404')).toHaveLength(2);

      // views of Home are states, replayed at every size
      const views = store.listStates(run.id, home0.id).filter((s) => s.source === 'click-view');
      expect(views.map((v) => v.name)).toEqual(expect.arrayContaining(['View: Grid', 'View: Saved']));
      for (const v of views) {
        expect(v.steps).toHaveLength(1);
        expect(v.viewports).toEqual(['desktop', 'tablet', 'mobile']);
      }
      expect(
        store.listJobs(run.id).filter((j) => j.routeId === home0.id && j.stateKey.startsWith('view_')),
      ).toHaveLength(views.length * 3);

      // the click that led to a page is an edge of the link graph, with its label
      expect(store.listLinks(run.id)).toContainEqual(
        expect.objectContaining({ from: home0.id, to: pricing.id, kind: 'click', trigger: 'See plans' }),
      );
      // the control's CSS key is kept too, so capture can find its box for a prototype link
      expect(
        store.listLinks(run.id).find((l) => l.kind === 'click' && l.to === pricing.id)?.triggerKey,
      ).toMatch(/\S/);

      // flows: the hidden screen gets a journey from Home that says what to click
      const bp = buildBlueprint(store, run.id, run.config as RunConfig);
      const hiddenFlow = bp.flows.find((f) => f.steps.at(-1)!.route === pricing.id)!;
      expect(hiddenFlow.name).toMatch(/^Hidden: /);
      expect(hiddenFlow.steps[0]).toMatchObject({
        route: home0.id,
        action: { kind: 'click', label: 'See plans' },
      });
      expect(bp.flows.some((f) => f.name.includes('(') && f.name.includes('steps)'))).toBe(false); // no form on this site

      // the Read me, Site map and report list the same two gaps, from the coverage table
      expect(
        buildCoverage(store, run.id, run.config as RunConfig, bp).notCaptured.map((g) => g.label),
      ).toEqual(['/spa/team/:id', '/spa/account/delete']);

      const cov = store.listCoverage(run.id);
      expect(cov).toContainEqual(
        expect.objectContaining({ reason: 'needs-example', label: '/spa/team/:id' }),
      );
      expect(cov).toContainEqual(expect.objectContaining({ reason: 'unsafe', label: '/spa/account/delete' }));
      expect(cov.filter((c) => c.status === 'captured').length).toBeGreaterThanOrEqual(6);
    } finally {
      store.close();
    }
    expect(fx.requests.filter((q) => q.method !== 'GET' && q.method !== 'HEAD')).toEqual([]);
  }, 240_000);
});
