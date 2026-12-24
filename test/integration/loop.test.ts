import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import { daemonRequest } from '../../src/daemon/client.js';
import { startDaemon, type CaptureOutcome, type DaemonHandle } from '../../src/daemon/server.js';
import { discover, discoverOptionsFrom } from '../../src/discover/crawler.js';
import { endpointPrefix } from '../../src/figma/contract.js';
import { planJobs } from '../../src/plan.js';
import { Store } from '../../src/store/db.js';
import { scopeFromConfig } from '../../src/url/scope.js';
import { startFakeFigma, type FakeFigma } from '../fixtures/fake-figma.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let ff: FakeFigma;
let daemon: DaemonHandle;
const dir = mkdtempSync(join(tmpdir(), 'lmcap-loop-'));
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

describe('full loop', () => {
  it('captures every planned job exactly once, then resumes with nothing to do', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop,mobile',
      maxDepth: '1',
    });
    const store = new Store(db);
    const run = store.createRun({
      startUrl: config.startUrl,
      fileKey: config.figma.fileKey,
      fileUrl: config.figma.fileUrl,
      config,
    });
    const pool = new BrowserPool({
      headed: false,
      navTimeoutMs: 15_000,
      actionTimeoutMs: 5000,
      guard: {
        scope: scopeFromConfig(config),
        mutationGuard: 'strict',
        allowPost: [],
        figmaEndpointPrefix: endpointPrefix(ff.contract),
        blockTrackers: true,
      },
    });
    const found = await discover(pool, discoverOptionsFrom(config, scopeFromConfig(config)));
    await pool.close();
    for (const r of found.routes) {
      const row = store.upsertRoute(run.id, {
        canonical: r.canonical,
        fetchUrl: r.fetchUrl,
        depth: r.depth,
        source: r.source,
        template: r.template,
        ord: r.ord,
      });
      store.updateRoute(row.id, {
        status: r.skipReason ? 'skipped' : 'keep',
        skipReason: r.skipReason ?? null,
        title: r.title ?? null,
      });
    }
    const { jobs } = planJobs(store, run.id, config);
    const L = { maxAttempts: 3, maxPolls: 10 };

    for (let guard = 0; guard < 50; guard++) {
      for (const j of store.awaitingPoll(run.id)) {
        const st = ff.status(j.captureId!);
        store.applyJobEvent(
          j.id,
          st.status === 'completed'
            ? { type: 'completed', nodeId: st.nodeId ?? null }
            : { type: 'poll-pending' },
          L,
        );
      }
      const batch = store.nextToCapture(run.id, 4);
      if (!batch.length && !store.awaitingPoll(run.id).length) break;
      if (batch.length) {
        await daemonRequest(socket, '/prepare', { runId: run.id, jobIds: batch.map((b) => b.id) });
        await daemonRequest<{ results: CaptureOutcome[] }>(socket, '/capture', {
          runId: run.id,
          pairs: batch.map((b) => ({ jobId: b.id, captureId: ff.issue() })),
        });
      }
    }
    const p = store.progress(run.id);
    expect(p.completed).toBe(jobs);
    expect(ff.submissions).toHaveLength(jobs);
    expect(new Set(ff.submissions.map((s) => `${s.url}|${s.width}`)).size).toBe(jobs);
    expect(store.resumeRun(run.id)).toBe(0);
    expect(store.nextToCapture(run.id, 10)).toEqual([]);
    store.close();
  });
});
