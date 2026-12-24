import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildRunConfig } from '../../src/config/load.js';
import { daemonRequest } from '../../src/daemon/client.js';
import { startDaemon, type CaptureOutcome, type DaemonHandle } from '../../src/daemon/server.js';
import { Store } from '../../src/store/db.js';
import { startFakeFigma, type FakeFigma } from '../fixtures/fake-figma.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let ff: FakeFigma;
let daemon: DaemonHandle;
const dir = mkdtempSync(join(tmpdir(), 'lmcap-'));
const socketPath = join(dir, 'd.sock');
const dbPath = join(dir, 'lmcap.db');

beforeAll(async () => {
  fx = await startFixtureServer();
  ff = await startFakeFigma();
  daemon = await startDaemon({ socketPath, dbPath, contract: ff.contract, idleMs: 60_000 });
});
afterAll(async () => {
  await daemon.close();
  await ff.close();
  await fx.close();
});

describe('daemon', () => {
  it('prepares ahead, captures in order, and records transitions', async () => {
    const store = new Store(dbPath);
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop,mobile',
    });
    const run = store.createRun({
      startUrl: config.startUrl,
      fileKey: config.figma.fileKey,
      fileUrl: config.figma.fileUrl,
      config,
    });
    const route = store.upsertRoute(run.id, {
      canonical: `${fx.base}/about`,
      fetchUrl: `${fx.base}/about`,
      depth: 1,
      source: 'link',
      template: '/about',
      ord: 0,
    });
    const missing = store.upsertRoute(run.id, {
      canonical: `${fx.base}/gone`,
      fetchUrl: `${fx.base}/gone`,
      depth: 1,
      source: 'link',
      template: '/gone',
      ord: 1,
    });
    const jd = store.ensureJob(run.id, route.id, 'desktop', '', 0);
    const jm = store.ensureJob(run.id, route.id, 'mobile', '', 1);
    const jx = store.ensureJob(run.id, missing.id, 'desktop', '', 2);

    await daemonRequest(socketPath, '/prepare', { runId: run.id, jobIds: [jd.id, jm.id, jx.id] });
    const { results } = await daemonRequest<{ results: CaptureOutcome[] }>(socketPath, '/capture', {
      runId: run.id,
      pairs: [
        { jobId: jd.id, captureId: ff.issue() },
        { jobId: jm.id, captureId: ff.issue() },
        { jobId: jx.id, captureId: ff.issue() },
      ],
    });
    expect(results.map((r) => [r.ok, r.code ?? null])).toEqual([
      [true, null],
      [true, null],
      [false, 'LMC-NAV-002'],
    ]);
    expect(ff.submissions.map((s) => s.width)).toEqual([1440, 390]);
    expect(store.getJob(jd.id).status).toBe('submitted');
    expect(store.getJob(jx.id).status).toBe('failed'); // 404 is not retryable
    expect(store.getJob(jd.id).timings).toMatchObject({
      navMs: expect.any(Number),
      readyMs: expect.any(Number),
      captureMs: expect.any(Number),
    });

    const late = store.upsertRoute(run.id, {
      canonical: `${fx.base}/late-chunk`,
      fetchUrl: `${fx.base}/late-chunk`,
      depth: 1,
      source: 'link',
      template: '/late-chunk',
      ord: 2,
    });
    const jl = store.ensureJob(run.id, late.id, 'desktop', '', 3);
    await daemonRequest(socketPath, '/prepare', { runId: run.id, jobIds: [jl.id] });
    await daemonRequest<{ results: CaptureOutcome[] }>(socketPath, '/capture', {
      runId: run.id,
      pairs: [{ jobId: jl.id, captureId: ff.issue() }],
    });
    expect(store.getJob(jl.id).timings).toMatchObject({ placeholders: 0, skeletons: 0, hiddenContent: 0 });
    expect(ff.submissions.at(-1)!.text).toContain('Section 2');
    store.close();
  });

  it('lightens heavy pages before the capture, unless turned off', async () => {
    const store = new Store(dbPath);
    const sizes: Record<string, number> = {};
    for (const enabled of [true, false]) {
      const config = buildRunConfig(
        {
          url: `${fx.base}/`,
          figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
          authorized: true,
          viewports: 'desktop',
        },
        { lighten: { enabled } },
      );
      const run = store.createRun({
        startUrl: config.startUrl,
        fileKey: config.figma.fileKey,
        fileUrl: config.figma.fileUrl,
        config,
      });
      const route = store.upsertRoute(run.id, {
        canonical: `${fx.base}/heavy`,
        fetchUrl: `${fx.base}/heavy`,
        depth: 1,
        source: 'link',
        template: '/heavy',
        ord: 0,
      });
      const job = store.ensureJob(run.id, route.id, 'desktop', '', 0);
      const { results } = await daemonRequest<{ results: CaptureOutcome[] }>(socketPath, '/capture', {
        runId: run.id,
        pairs: [{ jobId: job.id, captureId: ff.issue() }],
      });
      expect(results[0]).toMatchObject({ ok: true });
      sizes[String(enabled)] = ff.submissions.at(-1)!.bytes;
      expect(ff.submissions.at(-1)!.text).toContain('Heavy page');
      const t = store.getJob(job.id).timings!;
      if (enabled)
        expect(t).toMatchObject({ flattened: 1, flattenedNodes: expect.any(Number), lightenLevel: 0 });
      else expect(t.flattened).toBeUndefined();
    }
    expect(sizes.true).toBeLessThan(sizes.false!);
    store.close();
  });
});
