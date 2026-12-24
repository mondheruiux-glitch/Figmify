import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRunConfig } from '../src/config/load.js';
import { computeBench } from '../src/cli/commands/bench.js';
import { daemonRequest } from '../src/daemon/client.js';
import { startDaemon, type CaptureOutcome } from '../src/daemon/server.js';
import { planJobs } from '../src/plan.js';
import { Store } from '../src/store/db.js';
import { startFakeFigma } from '../test/fixtures/fake-figma.js';
import { startFixtureServer } from '../test/fixtures/server.js';

const dir = mkdtempSync(join(tmpdir(), 'lmcap-bench-'));
const fx = await startFixtureServer();
const ff = await startFakeFigma();
const socket = join(dir, 'd.sock');
const db = join(dir, 'lmcap.db');
const daemon = await startDaemon({ socketPath: socket, dbPath: db, contract: ff.contract });

try {
  const config = buildRunConfig({
    url: `${fx.base}/`,
    figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
    authorized: true,
    viewports: 'desktop,tablet,mobile',
  });
  const store = new Store(db);
  const run = store.createRun({
    startUrl: config.startUrl,
    fileKey: config.figma.fileKey,
    fileUrl: config.figma.fileUrl,
    config,
  });
  const paths = [
    '/',
    '/about',
    '/pricing',
    '/fluid',
    '/js-layout',
    '/components',
    '/late-timer',
    '/late-chunk',
    '/mirror',
    '/spacer',
  ];
  paths.forEach((p, i) => {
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
    const batch = store.nextToCapture(run.id, 6);
    if (!batch.length && !store.awaitingPoll(run.id).length) break;
    if (batch.length) {
      await daemonRequest(socket, '/prepare', { runId: run.id, jobIds: batch.map((b) => b.id) });
      await daemonRequest<{ results: CaptureOutcome[] }>(socket, '/capture', {
        runId: run.id,
        pairs: batch.map((b) => ({ jobId: b.id, captureId: ff.issue() })),
      });
    }
  }
  console.log(JSON.stringify(computeBench(store, store.getRun(run.id)), null, 2));
  store.close();
} finally {
  await daemon.close();
  await ff.close();
  await fx.close();
  rmSync(dir, { recursive: true, force: true });
}
