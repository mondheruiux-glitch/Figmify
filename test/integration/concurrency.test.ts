import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildRunConfig } from '../../src/config/load.js';
import { daemonRequest } from '../../src/daemon/client.js';
import { startDaemon, type CaptureOutcome, type DaemonHandle } from '../../src/daemon/server.js';
import { planJobs } from '../../src/plan.js';
import { Store } from '../../src/store/db.js';
import { startFakeFigma, type FakeFigma } from '../fixtures/fake-figma.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let ff: FakeFigma;
let daemon: DaemonHandle;
const dir = mkdtempSync(join(tmpdir(), 'lmcap-conc-'));
const socket = join(dir, 'd.sock');
const db = join(dir, 'lmcap.db');

beforeAll(async () => {
  fx = await startFixtureServer();
  ff = await startFakeFigma();
  daemon = await startDaemon({ socketPath: socket, dbPath: db, contract: ff.contract });
});
afterAll(async () => {
  await daemon.close();
  await ff.close();
  await fx.close();
});

describe('concurrent captures', () => {
  it('captures 9 jobs across 3 sizes with captureConcurrency=3 without mixing capture IDs or widths', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop,tablet,mobile',
    });
    config.run.captureConcurrency = 3;
    const store = new Store(db);
    const run = store.createRun({
      startUrl: config.startUrl,
      fileKey: config.figma.fileKey,
      fileUrl: config.figma.fileUrl,
      config,
    });
    ['/index.html', '/about', '/pricing'].forEach((p, i) => {
      const r = store.upsertRoute(run.id, {
        canonical: `${fx.base}${p}`,
        fetchUrl: `${fx.base}${p}`,
        depth: 1,
        source: 'link',
        template: p,
        ord: i,
      });
      store.updateRoute(r.id, { status: 'keep', title: p });
    });
    planJobs(store, run.id, config);
    const jobs = store.nextToCapture(run.id, 9);
    expect(jobs).toHaveLength(9);

    await daemonRequest(socket, '/prepare', { runId: run.id, jobIds: jobs.map((j) => j.id) });
    const issued = new Map<string, { width: number }>();
    const vps = new Map(config.viewports.map((v) => [v.id, v]));
    const pairs = jobs.map((j) => {
      const cid = ff.issue();
      issued.set(cid, { width: vps.get(j.viewportId)!.width });
      return { jobId: j.id, captureId: cid };
    });
    const res = await daemonRequest<{ results: CaptureOutcome[] }>(socket, '/capture', {
      runId: run.id,
      pairs,
    });
    expect(res.results).toHaveLength(9);
    expect(res.results.every((r) => r.ok)).toBe(true);
    expect(ff.submissions).toHaveLength(9);
    const seenIds = new Set<string>();
    for (const sub of ff.submissions) {
      expect(seenIds.has(sub.captureId)).toBe(false);
      seenIds.add(sub.captureId);
      expect(sub.width).toBe(issued.get(sub.captureId)!.width);
    }
    store.close();
  });
});
