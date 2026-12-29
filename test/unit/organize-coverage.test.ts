import { describe, expect, it } from 'vitest';
import { organizeSteps, recordStep, stepData } from '../../src/cli/commands/organize.js';
import { loadBlueprint } from '../../src/structure/blueprint.js';
import { buildCoverage, noteReason } from '../../src/structure/coverage.js';
import { runScript } from './figma-mock.js';
import { scene } from './organize-scene.js';

type Scene = ReturnType<typeof scene>;

/** The seeded site plus what a scan of the SPA fixture leaves behind: hidden screens, views and two gaps. */
function spa() {
  return scene(({ store, run, home }) => {
    const add = (path: string, title: string, ord: number, patch: Record<string, unknown>) => {
      const row = store.upsertRoute(run.id, {
        canonical: `https://s.test${path}`,
        fetchUrl: `https://s.test${path}`,
        depth: 1,
        source: 'link',
        template: path,
        ord,
      });
      store.updateRoute(row.id, { title, httpStatus: 200, ...patch });
      store.ensureJob(run.id, row.id, 'desktop', '', 0);
      return row.id;
    };
    const plans = add('/plans', 'Plans', 10, {
      source: 'click',
      hidden: true,
      via: [{ route: home, click: { key: '#plans', label: 'See plans' } }],
    });
    const settings = add('/settings', 'Settings', 11, { source: 'mined', hidden: true });
    add('/missing', 'Not found', 12, { source: '404', hidden: false });
    store.addLinks(run.id, [
      { from: home, to: plans, region: 'main', cta: true, n: 1, trigger: 'See plans', kind: 'click' },
    ]);
    void settings;
    store.upsertState(run.id, home, {
      key: 'view_1',
      name: 'View: Grid',
      viewports: null,
      ready: 'full',
      mocks: [],
      steps: [{ click: { css: '#grid' } }],
      source: 'click-view',
    });
    store.ensureJob(run.id, home, 'desktop', 'view_1', 1);
    const cov = (
      key: string,
      label: string,
      status: 'not-captured' | 'skipped' | 'captured',
      reason: string,
    ) => store.setCoverage(run.id, { key, label, status, reason: reason as never, detail: null });
    cov('a', '/spa/team/:id', 'not-captured', 'needs-example'); // #8
    cov('b', '/spa/account/delete', 'not-captured', 'unsafe'); // #9
    cov('c', '/spa/ghost', 'skipped', 'soft-404'); // never a screen
    cov('d', '/plans', 'captured', ''); // captured
  });
}

const texts = (x: Scene) =>
  x.figma
    .all()
    .filter((n) => n.type === 'TEXT')
    .map((t) => (t as unknown as { characters: string }).characters);

async function organize(x: Scene) {
  const bp = loadBlueprint(x.store, x.run.id, x.config);
  for (const step of organizeSteps(bp)) {
    const { file, data } = stepData(x.store, x.run.id, x.config, step);
    recordStep(x.store, x.run.id, step, await runScript(x.figma, file, data));
  }
  return bp;
}

describe('coverage', () => {
  it('lists exactly what was not captured (two screens, one sampled template), with a reason and a fix', () => {
    const x = spa();
    const bp = loadBlueprint(x.store, x.run.id, x.config);
    const { notCaptured, inFile } = buildCoverage(x.store, x.run.id, x.config, bp);
    expect(notCaptured.map((g) => [g.label, g.kind])).toEqual([
      ['/spa/team/:id', 'needs-example'],
      ['/spa/account/delete', 'unsafe'],
      ['/blog/:item', 'sampled'], // the seeded site has a second blog post that sampling left out
    ]);
    expect(notCaptured[0]!.fix).toBe('add --include /spa/team/42 (a real example address) and scan again');
    expect(notCaptured[1]!.reason).toMatch(/changes something/);
    expect(inFile.hidden).toBe(2);
  });

  it('adds screens behind a login, failed captures and form stops, and says what to do', () => {
    const x = spa();
    const route = x.store.listRoutes(x.run.id, 'keep').find((r) => r.id !== x.home)!;
    x.store.updateRoute(route.id, { status: 'skipped', skipReason: 'auth-required' });
    const job = x.store.ensureJob(x.run.id, x.home, 'desktop', 'later', 9);
    x.store.applyJobEvent(
      job.id,
      { type: 'assign', captureId: 'capxyz12345' },
      { maxAttempts: 1, maxPolls: 1 },
    );
    x.store.applyJobEvent(
      job.id,
      { type: 'failed', code: 'LMC-CAP-001', message: 'x', retryable: false },
      { maxAttempts: 1, maxPolls: 1 },
    );
    x.store.setCoverage(x.run.id, {
      key: 'f',
      label: '/apply',
      status: 'not-captured',
      reason: noteReason('stopped at "Review": no Continue button'),
      detail: { note: 'stopped at "Review": no Continue button' },
    });
    const bp = loadBlueprint(x.store, x.run.id, x.config);
    const kinds = buildCoverage(x.store, x.run.id, x.config, bp).notCaptured.map((g) => g.kind);
    expect(kinds).toEqual(
      expect.arrayContaining(['needs-example', 'unsafe', 'needs-login', 'failed', 'server-step']),
    );
  });

  it('names a page once when a video or player on it showed nothing', () => {
    const x = spa();
    const jobs = x.store.listJobs(x.run.id).filter((j) => j.status === 'completed');
    for (const j of jobs.filter((o) => o.routeId === jobs[0]!.routeId))
      x.store.setTimings(j.id, { mediaPictures: 2, mediaEmpty: 1 });
    const bp = loadBlueprint(x.store, x.run.id, x.config);
    const gaps = buildCoverage(x.store, x.run.id, x.config, bp).notCaptured;
    expect(gaps.filter((g) => g.kind === 'empty-media')).toHaveLength(1);
  });

  it('maps a form walker note to a reason', () => {
    expect(
      noteReason('stopped at "Pay": no Continue button (a publish, pay or submit step is never pressed)'),
    ).toBe('server-step');
    expect(noteReason('stopped at "Log in": sign-in needed (run lmcap login)')).toBe('needs-login');
    expect(noteReason('"Bank": left empty on purpose: Sort code')).toBe('unsafe');
    expect(noteReason('a step could not be completed (LMC-NAV-003)')).toBe('failed');
  });
});

describe('Read me and Site map (mock Figma)', () => {
  it('say what is in the file and list the gaps, nothing else', async () => {
    const x = spa();
    await organize(x);
    const t = texts(x);
    const missing = t.filter((s) => s.includes('To capture it:'));
    expect(missing).toHaveLength(3);
    expect(missing[0]).toContain('/spa/team/:id');
    expect(missing[1]).toContain('/spa/account/delete');
    expect(missing[2]).toContain('/blog/:item');
    expect(t.some((s) => /^\d+ pages?, \d+ screens? \(1 of them states/.test(s))).toBe(true);
    expect(t.some((s) => s.startsWith('2 screens with no link on the site'))).toBe(true);
    // Site map: the last column holds the same ones; hidden pages say how they were found.
    const gaps = x.figma.all().filter((n) => n.name.startsWith('Not captured /'));
    expect(gaps.map((n) => n.name)).toEqual([
      'Not captured /spa/team/:id',
      'Not captured /spa/account/delete',
      'Not captured /blog/:item',
    ]);
    expect(t).toContain('No link · opened by "See plans"');
    expect(t).toContain('Router only');
    expect(t).toContain('404');
    expect(t).toContain('Views: Grid');
    // Click-opened pages get a dashed connector, the router-only page none.
    const names = x.figma.all().map((n) => n.name);
    expect(names).toContain('Branch (click)');
  });

  it('with nothing left out, the Read me says so and the Site map has no last column', async () => {
    // The seeded second blog post becomes a plain duplicate, so no page is left out by sampling.
    const x = scene(({ store, run }) => {
      const b = store.listRoutes(run.id).find((r) => r.skipReason === 'template-sample-limit')!;
      store.updateRoute(b.id, { skipReason: 'redirect-duplicate' });
    });
    await organize(x);
    const t = texts(x);
    expect(t.some((s) => s.startsWith('Nothing that lmcap found was left out'))).toBe(true);
    expect(x.figma.all().some((n) => n.name.startsWith('Not captured'))).toBe(false);
  });
});

describe('pages the scan met but did not capture', () => {
  it('lists pages that failed to load and counts sampled pages per template, but not dead links', () => {
    const x = scene(({ store, run }) => {
      const skip = (path: string, template: string, skipReason: string, ord: number) => {
        const row = store.upsertRoute(run.id, {
          canonical: `https://s.test${path}`,
          fetchUrl: `https://s.test${path}`,
          depth: 1,
          source: 'link',
          template,
          ord,
        });
        store.updateRoute(row.id, { status: 'skipped', skipReason });
      };
      skip('/broken', '/broken', 'http-500', 20);
      skip('/gone', '/gone', 'http-404', 21);
      skip('/slow', '/slow', 'nav-failed', 22);
      for (let i = 0; i < 4; i++) skip(`/news/${i}`, '/news/:id', 'template-sample-limit', 30 + i);
    });
    const bp = loadBlueprint(x.store, x.run.id, x.config);
    const got = buildCoverage(x.store, x.run.id, x.config, bp).notCaptured;
    expect(got.map((g) => [g.label, g.kind])).toEqual([
      ['/broken', 'unreachable'],
      ['/slow', 'unreachable'],
      ['/blog/:item', 'sampled'],
      ['/news/:id', 'sampled'],
    ]);
    expect(got[0]!.reason).toContain('HTTP 500');
    expect(got[3]!.reason).toContain('4 more pages');
  });
});
