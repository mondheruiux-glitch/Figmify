import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, Store } from '../../src/store/db.js';

const L = { maxAttempts: 3, maxPolls: 10 };

function seed() {
  const s = new Store(':memory:');
  const run = s.createRun({
    startUrl: 'https://a.test/',
    fileKey: 'AbCdEfGhIjKlMnOpQrStUv',
    fileUrl: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
    config: { x: 1 },
  });
  const r1 = s.upsertRoute(run.id, {
    canonical: 'https://a.test/',
    fetchUrl: 'https://a.test/',
    depth: 0,
    source: 'start',
    template: '/',
    ord: 0,
  });
  const r2 = s.upsertRoute(run.id, {
    canonical: 'https://a.test/b',
    fetchUrl: 'https://a.test/b/',
    depth: 1,
    source: 'link',
    template: '/b',
    ord: 1,
  });
  return { s, run, r1, r2 };
}

describe('Store', () => {
  it('upserts routes idempotently by canonical URL', () => {
    const { s, run, r1 } = seed();
    const again = s.upsertRoute(run.id, {
      canonical: 'https://a.test/',
      fetchUrl: 'https://a.test/',
      depth: 3,
      source: 'link',
      template: '/',
      ord: 9,
    });
    expect(again.id).toBe(r1.id);
    expect(again.depth).toBe(0);
    expect(s.listRoutes(run.id)).toHaveLength(2);
  });

  it('hands out queued jobs in order and tracks progress', () => {
    const { s, run, r1, r2 } = seed();
    const a = s.ensureJob(run.id, r1.id, 'desktop', '', 0);
    s.ensureJob(run.id, r1.id, 'mobile', '', 1);
    s.ensureJob(run.id, r2.id, 'desktop', '', 2);
    expect(s.ensureJob(run.id, r1.id, 'desktop', '', 0).id).toBe(a.id);
    expect(s.nextToCapture(run.id, 2).map((j) => j.viewportId)).toEqual(['desktop', 'mobile']);
    s.applyJobEvent(a.id, { type: 'assign', captureId: 'abcdefgh1' }, L);
    s.applyJobEvent(a.id, { type: 'submitted' }, L);
    expect(s.awaitingPoll(run.id).map((j) => j.captureId)).toEqual(['abcdefgh1']);
    s.applyJobEvent(a.id, { type: 'completed', nodeId: '1:2' }, L);
    expect(s.progress(run.id)).toMatchObject({ total: 3, completed: 1, queued: 2 });
    expect(s.getJob(a.id)).toMatchObject({ status: 'completed', nodeId: '1:2' });
  });

  it('records every issued capture ID and its outcome', () => {
    const { s, run, r1 } = seed();
    const j = s.ensureJob(run.id, r1.id, 'desktop', '', 0);
    s.applyJobEvent(j.id, { type: 'assign', captureId: 'abcdefgh1' }, L);
    s.applyJobEvent(j.id, { type: 'failed', code: 'LMC-CAP-002', message: 'x', retryable: true }, L);
    expect(s.captureIdOutcome('abcdefgh1')).toBe('burned:LMC-CAP-002');
  });

  it('resume requeues capturing jobs only', () => {
    const { s, run, r1, r2 } = seed();
    const a = s.ensureJob(run.id, r1.id, 'desktop', '', 0);
    const b = s.ensureJob(run.id, r2.id, 'desktop', '', 1);
    s.applyJobEvent(a.id, { type: 'assign', captureId: 'abcdefgh1' }, L);
    s.applyJobEvent(b.id, { type: 'assign', captureId: 'abcdefgh2' }, L);
    s.applyJobEvent(b.id, { type: 'submitted' }, L);
    expect(s.resumeRun(run.id)).toBe(1);
    expect(s.getJob(a.id).status).toBe('queued');
    expect(s.getJob(b.id).status).toBe('submitted');
  });

  it('recovers a capture that has been running longer than any capture can take', () => {
    const { s, run, r1, r2 } = seed();
    const a = s.ensureJob(run.id, r1.id, 'desktop', '', 0);
    const b = s.ensureJob(run.id, r2.id, 'desktop', '', 1);
    s.applyJobEvent(a.id, { type: 'assign', captureId: 'abcdefgh1' }, L);
    s.applyJobEvent(b.id, { type: 'assign', captureId: 'abcdefgh2' }, L);
    // Nothing is old yet: a capture in flight is left alone.
    expect(s.recoverStale(run.id, 60_000)).toEqual([]);
    expect(s.getJob(a.id).status).toBe('capturing');
    // Both are older than the limit: both lost their worker.
    expect(s.recoverStale(run.id, -1).sort()).toEqual([a.id, b.id].sort());
    expect(s.getJob(a.id).status).toBe('queued');
    expect(s.captureIdOutcome('abcdefgh1')).toBe('abandoned');
  });

  it('finds the active run for the same site and file', () => {
    const { s, run } = seed();
    expect(s.findActiveRun('https://a.test/', 'AbCdEfGhIjKlMnOpQrStUv')?.id).toBe(run.id);
    s.setRunStatus(run.id, 'done');
    expect(s.findActiveRun('https://a.test/', 'AbCdEfGhIjKlMnOpQrStUv')).toBeUndefined();
  });

  it('requeues a completed incomplete job on recapture', () => {
    const { s, run, r1 } = seed();
    const j = s.ensureJob(run.id, r1.id, 'mobile', '', 0);
    s.applyJobEvent(j.id, { type: 'assign', captureId: 'abcdefgh1' }, L);
    s.applyJobEvent(j.id, { type: 'submitted' }, L);
    s.applyJobEvent(j.id, { type: 'completed', nodeId: '1:2' }, L);
    s.setTimings(j.id, {
      navMs: 100,
      readyMs: 200,
      captureMs: 300,
      placeholders: 2,
      skeletons: 0,
      hiddenContent: 0,
    });
    s.applyJobEvent(j.id, { type: 'recapture' }, L);
    expect(s.getJob(j.id)).toMatchObject({ status: 'queued', captureId: null, nodeId: null, attempts: 0 });
  });
});

describe('Store: how screens are reached, and what was left out', () => {
  it('keeps via, hidden and the source of a route', () => {
    const { s, run, r2 } = seed();
    expect(s.getRoute(r2.id)).toMatchObject({ via: null, hidden: false, source: 'link' });
    s.updateRoute(r2.id, {
      source: 'click',
      hidden: true,
      via: [{ route: 'r_x', click: { key: '#go', label: 'See plans' } }],
    });
    expect(s.getRoute(r2.id)).toMatchObject({
      source: 'click',
      hidden: true,
      via: [{ route: 'r_x', click: { key: '#go', label: 'See plans' } }],
    });
    s.updateRoute(r2.id, { via: null });
    expect(s.getRoute(r2.id).via).toBeNull();
    expect(s.listRoutes(run.id).map((r) => r.hidden)).toEqual([false, true]);
  });

  it('keeps the control that led along a link, and the link kind', () => {
    const { s, run, r1, r2 } = seed();
    s.addLinks(run.id, [
      { from: r1.id, to: r2.id, region: 'main', cta: true, n: 1, trigger: 'See plans', kind: 'click' },
      { from: r2.id, to: r1.id, region: 'nav', cta: false, n: 2 },
    ]);
    expect(s.listLinks(run.id)).toEqual([
      { from: r1.id, to: r2.id, region: 'main', cta: true, n: 1, trigger: 'See plans', kind: 'click' },
      { from: r2.id, to: r1.id, region: 'nav', cta: false, n: 2 },
    ]);
  });

  it('keeps the control behind a click edge, and the first one seen wins', () => {
    const { s, run } = seed();
    const base = { from: 'r1', to: 'r2', region: 'main' as const, cta: true, n: 1, kind: 'click' as const };
    s.addLinks(run.id, [{ ...base, trigger: 'Open', triggerKey: '#open' }]);
    s.addLinks(run.id, [{ ...base, trigger: 'Other', triggerKey: '#other' }]);
    expect(s.listLinks(run.id)).toEqual([{ ...base, n: 2, trigger: 'Open', triggerKey: '#open' }]);
  });

  it('records coverage once per key, newest word wins, newest first rows keep their order', () => {
    const { s, run } = seed();
    s.setCoverage(run.id, {
      key: 'a',
      label: '/team/:id',
      status: 'not-captured',
      reason: 'needs-example',
      detail: null,
    });
    s.setCoverage(run.id, { key: 'b', label: '/x', status: 'skipped', reason: 'soft-404', detail: { n: 1 } });
    s.setCoverage(run.id, { key: 'a', label: '/team/:id', status: 'captured', reason: '', detail: null });
    expect(s.listCoverage(run.id).map((c) => [c.key, c.status, c.reason])).toEqual([
      ['a', 'captured', ''],
      ['b', 'skipped', 'soft-404'],
    ]);
    expect(s.listCoverage(run.id)[1]!.detail).toEqual({ n: 1 });
  });

  it('upgrades a database made before this change, keeping its rows, and opens twice without error', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lmcap-db-'));
    const file = join(dir, 'old.db');
    const old = new DatabaseSync(file);
    MIGRATIONS.slice(0, 4).forEach((sql) => old.exec(sql));
    old.exec('PRAGMA user_version = 4');
    old
      .prepare(
        "INSERT INTO runs (id, start_url, file_key, file_url, config_json, authorized_at, status, created_at) VALUES ('run1','https://a.test/','k','u','{}','t','active','t')",
      )
      .run();
    old
      .prepare(
        "INSERT INTO routes (id, run_id, canonical, fetch_url, depth, source, template, ord, discovered_at) VALUES ('r1','run1','https://a.test/','https://a.test/',0,'start','/',0,'t')",
      )
      .run();
    old
      .prepare(
        "INSERT INTO links (run_id, from_route, to_route, region, cta, n) VALUES ('run1','r1','r1','nav',0,1)",
      )
      .run();
    old.close();
    const s = new Store(file);
    expect(s.getRoute('r1')).toMatchObject({ via: null, hidden: false });
    expect(s.listLinks('run1')).toEqual([{ from: 'r1', to: 'r1', region: 'nav', cta: false, n: 1 }]);
    s.setCoverage('run1', { key: 'k', label: 'l', status: 'skipped', reason: 'budget', detail: null });
    s.close();
    const again = new Store(file);
    expect(again.listCoverage('run1')).toHaveLength(1);
    again.close();
  });
});
