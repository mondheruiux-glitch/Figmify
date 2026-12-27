import { pollAfterMs } from '../../figma/call-budget.js';
import { loadContract } from '../../figma/contract.js';
import { etaOf } from '../../eta.js';
import { noteCaptures } from '../../relay/approvals.js';
import { expectTickets } from '../../relay/captures.js';
import { sleep } from '../../util.js';
import { parseArgs } from 'node:util';
import { daemonRequest, ensureDaemon } from '../../daemon/client.js';
import { AppError } from '../../errors.js';
import { emit } from '../output.js';
import { jobLabel, openRun } from '../run-context.js';

export async function next(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, batch: { type: 'string' } },
    strict: true,
  });
  const { p, store, run, config } = openRun(values.run);
  try {
    if (run.status === 'paused-auth') {
      emit({
        run: run.id,
        paused: 'auth',
        hint: `Session expired: run \`lmcap login --url ${run.startUrl}\` (see docs/INSTALL.md), then /lmcap again`,
      });
      return;
    }
    // A capture that lost its worker (killed daemon or CLI) goes back to the queue instead of blocking the run.
    store.recoverStale(run.id, config.run.captureTimeoutMs + 120_000, {
      maxAttempts: config.run.maxAttempts,
      maxPolls: 10,
    });
    const batch = Number(values.batch ?? config.run.batchSize);
    const vps = new Map(config.viewports.map((v) => [v.id, v]));
    // A capture is asked about only once Figma has had time to finish it: an early question is a wasted call.
    const { pollIntervalMs } = loadContract();
    const submitted = store.awaitingPoll(run.id);
    const dueIn = (j: (typeof submitted)[number]) =>
      Date.parse(j.updatedAt) + pollAfterMs(pollIntervalMs, j.polls) - Date.now();
    let ripe = submitted.filter((j) => dueIn(j) <= 0);
    const jobs = store.nextToCapture(run.id, batch);
    const capture = jobs.map((j) => {
      const route = store.getRoute(j.routeId);
      const parent =
        config.figma.captureParent === 'section'
          ? store.getFigmaNode(run.id, `section:${route.id}`)
          : store.getFigmaNode(run.id, 'page');
      if (!parent) throw new AppError('LMC-FIG-004', 'run `lmcap figma-call setup` first');
      store.setJobParent(j.id, parent);
      const stateName = (j.stateKey && store.getState(run.id, j.routeId, j.stateKey)?.name) || j.stateKey;
      return { job: j.id, nodeId: parent, label: jobLabel(route, vps.get(j.viewportId)!, stateName) };
    });
    expectTickets(
      store,
      run.id,
      capture.map((c) => c.nodeId),
    );
    if (capture.length) {
      await ensureDaemon(p);
      await daemonRequest(p.socket, '/prepare', { runId: run.id, jobIds: capture.map((c) => c.job) });
    }
    // Nothing else to do: wait here until all are due, so they are asked about together.
    if (!capture.length && !ripe.length && submitted.length) {
      await sleep(Math.max(0, ...submitted.map(dueIn)));
      ripe = submitted; // a timer may fire a millisecond early: do not re-check
    }
    const poll = ripe.map((j) => ({ job: j.id, captureId: j.captureId }));
    noteCaptures(
      run,
      capture.map((c) => c.nodeId),
      poll.flatMap((x) => x.captureId ?? []),
    );
    const finished = !submitted.length && !capture.length;
    if (finished && store.progress(run.id).capturing === 0) store.setRunStatus(run.id, 'done');
    const eta = etaOf(store.listJobs(run.id));
    emit({ run: run.id, progress: store.progress(run.id), ...(eta ? { eta } : {}), poll, capture, finished });
  } finally {
    store.close();
  }
}
