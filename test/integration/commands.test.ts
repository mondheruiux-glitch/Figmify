import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { capture } from '../../src/cli/commands/capture.js';
import { next } from '../../src/cli/commands/next.js';
import { recapture } from '../../src/cli/commands/recapture.js';
import { record } from '../../src/cli/commands/record.js';
import { status } from '../../src/cli/commands/status.js';
import { buildRunConfig } from '../../src/config/load.js';
import { Preparer } from '../../src/daemon/preparer.js';
import { startDaemon, type DaemonHandle } from '../../src/daemon/server.js';
import { paths } from '../../src/paths.js';
import { planJobs } from '../../src/plan.js';
import { createRuntime } from '../../src/runtime.js';
import { Store } from '../../src/store/db.js';
import { startFakeFigma, type FakeFigma } from '../fixtures/fake-figma.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let ff: FakeFigma;
let daemon: DaemonHandle;
let store: Store;
let runId: string;
let config: ReturnType<typeof buildRunConfig>;
const home = process.env.LMCAP_HOME;

/** Runs a command and returns the JSON line it prints for Claude. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(cmd: (argv: string[]) => Promise<void>, ...argv: string[]): Promise<any> {
  const out: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((s) => (out.push(String(s)), true));
  try {
    await cmd(argv);
  } finally {
    spy.mockRestore();
  }
  return JSON.parse(out.at(-1)!);
}

beforeAll(async () => {
  process.env.LMCAP_HOME = mkdtempSync(join(tmpdir(), 'lmcap-cmd-'));
  fx = await startFixtureServer();
  ff = await startFakeFigma();
  // The commands read the contract from here, with a short processing time.
  process.env.LMCAP_CONTRACT = join(process.env.LMCAP_HOME, 'contract.json');
  writeFileSync(process.env.LMCAP_CONTRACT, JSON.stringify({ ...ff.contract, pollIntervalMs: 500 }));
  const p = paths();
  daemon = await startDaemon({ socketPath: p.socket, dbPath: p.db, contract: ff.contract });
  config = buildRunConfig({
    url: `${fx.base}/`,
    figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
    authorized: true,
    viewports: 'desktop,mobile',
  });
  store = new Store(p.db);
  runId = store.createRun({
    startUrl: config.startUrl,
    fileKey: config.figma.fileKey,
    fileUrl: config.figma.fileUrl,
    config,
  }).id;
  const route = store.upsertRoute(runId, {
    canonical: config.startUrl,
    fetchUrl: config.startUrl,
    depth: 0,
    source: 'start',
    template: '/',
    ord: 0,
  });
  store.updateRoute(route.id, { status: 'keep', title: 'Home' });
  planJobs(store, runId, config);
  store.setFigmaNode(runId, `section:${route.id}`, '1:1');
  store.setFigmaNode(runId, 'page', '1:0');
});
afterAll(async () => {
  store.close();
  await daemon.close();
  await ff.close();
  await fx.close();
  process.env.LMCAP_HOME = home;
  delete process.env.LMCAP_CONTRACT;
});

describe('the capture loop commands', () => {
  it('next, capture, record, status and recapture', { timeout: 60_000 }, async () => {
    const first = await run(next, '--run', runId);
    expect(first.capture).toHaveLength(2);
    expect(first.capture[0].label).toMatch(/^Home · Desktop/);

    const pairs = first.capture.map((c: { job: string }) => `${c.job}=${ff.issue()}`);
    const sent = await run(capture, '--run', runId, ...pairs);
    expect(sent).toEqual({ submitted: first.capture.map((c: { job: string }) => c.job), failed: [] });

    // Asked at once, next waits until Figma has had time, and only then lists the polls.
    const asked = Date.now();
    const polls = (await run(next, '--run', runId)).poll;
    expect(polls).toHaveLength(2);
    expect(Date.now() - asked).toBeGreaterThan(700);
    const counts = await run(
      record,
      '--run',
      runId,
      `${polls[0].job}=completed:5:1`,
      `${polls[1].job}=failed:figma said no`,
    );
    expect(counts).toEqual({ recorded: 2, completed: 1, pending: 0, failed: 1 });

    const stopped = await run(record, '--run', runId, 'rate-limit');
    expect(stopped).toMatchObject({ stop: true, code: 'LMC-FIG-006', figmaCalls: 4 });

    const state = await run(status, '--run', runId);
    expect(state.figmaCalls).toBe(4);
    expect(state.progress.total).toBe(2);
    expect(state.progress.completed).toBe(1);

    await expect(recapture(['--run', runId])).rejects.toThrow(/LMC-RUN-002|--incomplete/);
    const again = await run(recapture, '--run', runId, '--jobs', polls[0].job);
    expect(again.requeued).toBe(1);
    expect(store.getJob(polls[0].job).status).toBe('queued');
  });

  it('after a refused call, a later run finishes what is left', { timeout: 60_000 }, async () => {
    await run(record, '--run', runId, 'rate-limit');
    // The failed screen and the one sent back for recapture are both still to do.
    const resumed = await run(next, '--run', runId);
    expect(resumed.capture).toHaveLength(2);
    const pairs = resumed.capture.map((c: { job: string }) => `${c.job}=${ff.issue()}`);
    await run(capture, '--run', runId, ...pairs);
    // Ask and record until done, as the skill does: uploads that ended apart are due apart.
    let state = await run(next, '--run', runId);
    for (let n = 2; !state.finished && n < 8; n++) {
      for (const p of state.poll) await run(record, '--run', runId, `${p.job}=completed:5:${n++}`);
      state = await run(next, '--run', runId);
    }
    expect(state).toMatchObject({ poll: [], capture: [], finished: true });
  });

  it('record refuses a malformed item and changes nothing', async () => {
    await expect(record(['--run', runId, 'j_bad=done'])).rejects.toThrow();
  });
});

describe('Preparer', () => {
  it('prepares a job once, hands it out once, and closes pages left too long', async () => {
    const rt = createRuntime(config, ff.contract);
    const preparer = new Preparer(rt, new Map(config.viewports.map((v) => [v.id, v])), 2, store);
    const job = store.listJobs(runId)[0]!;
    const route = store.getRoute(job.routeId);
    try {
      const a = preparer.prepare(job, route);
      expect(preparer.prepare(job, route)).toBe(a);
      expect(preparer.size()).toBe(1);
      const page = await a;
      expect(page.finalUrl).toBe(config.startUrl);
      expect(preparer.take(job.id)).toBe(a);
      expect(preparer.take(job.id)).toBeUndefined();
      await page.page.close();

      const old = await preparer.prepare(job, route);
      await preparer.evict(-1);
      expect(preparer.size()).toBe(0);
      expect(old.page.isClosed()).toBe(true);
    } finally {
      await rt.close();
    }
  });
});
