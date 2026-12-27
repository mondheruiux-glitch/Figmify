import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildRunConfig } from '../../src/config/load.js';
import { daemonRequest, replaceStale } from '../../src/daemon/client.js';
import { socketLive } from '../../src/daemon/probe.js';
import { startDaemon, type CaptureOutcome, type DaemonHandle } from '../../src/daemon/server.js';
import { planJobs } from '../../src/plan.js';
import { Store } from '../../src/store/db.js';
import { startFakeFigma, type FakeFigma } from '../fixtures/fake-figma.js';

let server: Server;
let base: string;
let ff: FakeFigma;
let daemon: DaemonHandle;
const dir = mkdtempSync(join(tmpdir(), 'lmcap-finish-'));
const socket = join(dir, 'd.sock');
const db = join(dir, 'lmcap.db');

beforeAll(async () => {
  server = createServer((req, res) => {
    const heavy = req.url === '/heavy';
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><title>t</title><body${heavy ? ' data-fixture-bytes="30000000"' : ''}>
      <main><h1>Page</h1><div style="height:${heavy ? 200 : 10_000}px">Some text</div></main>`);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ff = await startFakeFigma();
  daemon = await startDaemon({ socketPath: socket, dbPath: db, contract: ff.contract });
});
afterAll(async () => {
  await daemon.close();
  await ff.close();
  server.closeAllConnections();
  server.close();
});

describe('captures finish with no option set', () => {
  it('a 30 MB page and a 10,000 px page both complete', async () => {
    const config = buildRunConfig({
      url: `${base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop',
    });
    const store = new Store(db);
    const run = store.createRun({
      startUrl: config.startUrl,
      fileKey: config.figma.fileKey,
      fileUrl: config.figma.fileUrl,
      config,
    });
    for (const [ord, path] of ['/heavy', '/tall'].entries()) {
      const row = store.upsertRoute(run.id, {
        canonical: base + path,
        fetchUrl: base + path,
        depth: 0,
        source: 'start',
        template: path,
        ord,
      });
      store.updateRoute(row.id, { status: 'keep' });
    }
    const { jobs } = planJobs(store, run.id, config);
    const queued = store.listJobs(run.id);
    for (const j of queued) store.setJobParent(j.id, '1:1');
    const tickets = queued.map((j) => ({ jobId: j.id, captureId: ff.issue() }));
    await daemonRequest<{ results: CaptureOutcome[] }>(socket, '/capture', { runId: run.id, pairs: tickets });
    const done = store.listJobs(run.id);
    expect(jobs).toBe(2);
    expect(done.map((j) => j.status)).toEqual(['submitted', 'submitted']);
    // What each screen really cost, for the time left.
    expect(done.every((j) => Number(j.timings?.wallMs) > 0)).toBe(true);
    // The heavy page was made lighter and sent again in the same attempt, with the same ID, up to the last level.
    expect(done.map((j) => [j.attempts, j.lightenLevel])).toEqual([
      [1, 2],
      [1, 0],
    ]);
    expect(ff.submissions.map((s) => s.captureId).sort()).toEqual(tickets.map((t) => t.captureId).sort());
    expect(Math.max(...done.map((j) => Number(j.timings?.heightPx)))).toBeGreaterThan(10_000);
    const large = store.listEvents(run.id, 'job.large');
    expect(large).toHaveLength(1);
    expect(Number(large[0]!.data?.bytes)).toBeGreaterThan(30_000_000);
    store.close();
  });
});

describe('a daemon running other code', () => {
  it('is replaced when it is idle, and kept when it runs this code', async () => {
    const sock = join(dir, 'old.sock');
    const old = await startDaemon({
      socketPath: sock,
      dbPath: db,
      contract: ff.contract,
      version: '0.0.1:1',
    });
    const health = await daemonRequest<{ version: string; active: number }>(sock, '/health');
    expect(health).toMatchObject({ version: '0.0.1:1', active: 0 });
    expect(await replaceStale(sock, health, '0.0.1:1')).toBe(false);
    expect(await replaceStale(sock, { ...health, active: 1 }, 'new')).toBe(false);
    expect(await socketLive(sock)).toBe(true);
    expect(await replaceStale(sock, health, 'new')).toBe(true);
    expect(await socketLive(sock)).toBe(false);
    await old.close();
  });

  it('counts idle time from the end of the last request', async () => {
    const sock = join(dir, 'idle.sock');
    const d = await startDaemon({ socketPath: sock, dbPath: db, contract: ff.contract, idleMs: 600 });
    await new Promise((r) => setTimeout(r, 400));
    await daemonRequest(sock, '/health');
    await new Promise((r) => setTimeout(r, 400));
    expect(await socketLive(sock)).toBe(true);
    await new Promise((r) => setTimeout(r, 600));
    expect(await socketLive(sock)).toBe(false);
    await d.close();
  });
});
