import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import { daemonRequest } from '../../src/daemon/client.js';
import { startDaemon, type CaptureOutcome, type DaemonHandle } from '../../src/daemon/server.js';
import { endpointPrefix } from '../../src/figma/contract.js';
import { arrangeData } from '../../src/figma/organizer.js';
import { exploreStates } from '../../src/interactions/explorer.js';
import { planJobs, planStateJobs } from '../../src/plan.js';
import { Store } from '../../src/store/db.js';
import { scopeFromConfig } from '../../src/url/scope.js';
import { shortHash } from '../../src/util.js';
import { startFakeFigma, type FakeFigma } from '../fixtures/fake-figma.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let ff: FakeFigma;
let daemon: DaemonHandle;
const dir = mkdtempSync(join(tmpdir(), 'lmcap-state-loop-'));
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

describe('state loop', () => {
  it('captures default page plus auto-explored states and arranges rows 0..3', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/components`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop',
      maxDepth: '0',
    });
    config.interactions.auto = true;
    config.interactions.maxStatesPerRoute = 3;

    const store = new Store(db);
    const run = store.createRun({
      startUrl: config.startUrl,
      fileKey: config.figma.fileKey,
      fileUrl: config.figma.fileUrl,
      config,
    });
    const route = store.upsertRoute(run.id, {
      canonical: `${fx.base}/components`,
      fetchUrl: `${fx.base}/components`,
      depth: 0,
      source: 'start',
      template: '/components',
      ord: 0,
    });
    store.updateRoute(route.id, { status: 'keep', title: 'Components' });
    store.setFigmaNode(run.id, `section:${route.id}`, '99:1');

    const scope = scopeFromConfig(config);
    const pool = new BrowserPool({
      headed: false,
      navTimeoutMs: 15_000,
      actionTimeoutMs: 5000,
      guard: {
        scope,
        mutationGuard: 'strict',
        allowPost: [],
        figmaEndpointPrefix: endpointPrefix(ff.contract),
        blockTrackers: true,
      },
    });
    try {
      const explored = await exploreStates(pool, route, config.viewports[0]!, config, scope);
      for (const st of explored) {
        const key = `s_${shortHash(st.name + JSON.stringify(st.steps) + '[]', 8)}`;
        store.upsertState(run.id, route.id, {
          key,
          name: st.name,
          viewports: ['desktop'],
          ready: 'full',
          mocks: [],
          steps: st.steps,
          source: 'auto',
        });
      }
    } finally {
      await pool.close();
    }

    const { jobs: pageJobs } = planJobs(store, run.id, config);
    const { jobs: stateJobs } = planStateJobs(store, run.id, config);
    expect(pageJobs).toBe(1);
    expect(stateJobs).toBe(3);

    const L = { maxAttempts: 3, maxPolls: 10 };
    for (let guard = 0; guard < 30; guard++) {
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

    expect(ff.submissions).toHaveLength(4);
    expect(new Set(ff.submissions.map((s) => s.stateMarker)).size).toBeGreaterThanOrEqual(3);

    const arranged = arrangeData(store, run.id, config);
    expect(arranged.frames.map((f) => f.row).sort()).toEqual([0, 1, 2, 3]);
    store.close();
  });
});
