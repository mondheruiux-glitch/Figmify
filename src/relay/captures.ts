import type { RunConfig } from '../config/schema.js';
import { loadContract, parseGenerateResponse, parsePollResponse } from '../figma/contract.js';
import type { JobRow, RunRow, Store } from '../store/db.js';
import { isLimit, stopForLimit } from './driver.js';

/** A ticket older than this is not used: Figma may have let it expire. */
const TICKET_MS = 30 * 60_000;

interface Ticket {
  captureId: string;
  nodeId: string;
}

/** `lmcap next` calls this: how many tickets it asked for, so no other capture call is ever taken for one. */
export function expectTickets(store: Store, runId: string, nodeIds: string[]): void {
  if (nodeIds.length) store.event(runId, 'relay.expect', { nodeIds });
}

/** Tickets that came in since `next` last asked, and which of the asked-for ones are still open. */
function ticketsOf(store: Store, runId: string) {
  const events = store.listEvents(runId);
  const at = events.findLastIndex((e) => e.kind === 'relay.expect');
  if (at < 0) return { got: [] as Ticket[], open: [] as string[] };
  const got = events
    .slice(at + 1)
    .filter((e) => e.kind === 'relay.ticket' && Date.now() - Date.parse(e.at) < TICKET_MS)
    .map((e) => e.data as unknown as Ticket);
  const open = [...(events[at]!.data!.nodeIds as string[])];
  for (const t of got) {
    const i = open.indexOf(t.nodeId);
    if (i >= 0) open.splice(i, 1);
  }
  return { got, open };
}

/** Pairs the tickets the hook recorded with the jobs that asked for them. */
export function ticketPairs(store: Store, runId: string): Array<{ jobId: string; captureId: string }> {
  const { got } = ticketsOf(store, runId);
  const used = new Set(store.listEvents(runId, 'relay.used').flatMap((e) => e.data!.captureIds as string[]));
  const jobs = store.nextToCapture(runId, 1000);
  const pairs: Array<{ jobId: string; captureId: string }> = [];
  for (const t of got) {
    if (used.has(t.captureId)) continue;
    const i = jobs.findIndex((j) => j.parentNodeId === t.nodeId);
    if (i >= 0) pairs.push({ jobId: jobs.splice(i, 1)[0]!.id, captureId: t.captureId });
  }
  if (pairs.length) store.event(runId, 'relay.used', { captureIds: pairs.map((p) => p.captureId) });
  return pairs;
}

/**
 * A `generate_figma_design` answer: a ticket `next` asked for, or the state of a capture lmcap uploaded.
 * Null when the call is not lmcap's; then nothing is recorded and Claude sees Figma's own answer.
 */
export function settleCapture(
  store: Store,
  input: Record<string, unknown>,
  answer: { text: string; failed: boolean },
  configOf: (run: RunRow) => RunConfig,
): Record<string, unknown> | null {
  const captureId = typeof input.captureId === 'string' ? input.captureId : null;
  if (captureId) {
    const job = store.findJobByCapture(captureId);
    if (!job) return null;
    const run = store.getRun(job.runId);
    if (run.fileKey !== input.fileKey) return null;
    if (isLimit(answer.text)) return stopForLimit({ store, run });
    return poll(store, job, answer, configOf(run));
  }
  const run = typeof input.fileKey === 'string' ? store.activeRunForFile(input.fileKey) : undefined;
  if (!run || typeof input.nodeId !== 'string') return null;
  const nodeId = input.nodeId.replace('-', ':');
  if (!ticketsOf(store, run.id).open.includes(nodeId)) return null;
  if (isLimit(answer.text)) return stopForLimit({ store, run });
  const id = answer.failed ? undefined : parseGenerateResponse(answer.text).captureId;
  if (!id) return { lmcap: 'failed', code: 'LMC-FIG-003', next: 'go on: lmcap next asks for it again' };
  store.event(run.id, 'relay.ticket', { captureId: id, nodeId } satisfies Ticket);
  store.event(run.id, 'figma.calls', { tickets: 1 });
  return { lmcap: 'recorded', ticket: true };
}

function poll(store: Store, job: JobRow, answer: { text: string; failed: boolean }, config: RunConfig) {
  const limits = { maxAttempts: config.run.maxAttempts, maxPolls: loadContract().maxPolls };
  const r = answer.failed ? ({ status: 'failed' } as const) : parsePollResponse(answer.text);
  store.event(job.runId, 'figma.calls', { polls: 1 });
  if (r.status === 'completed') {
    // Keep an ID only when it can be this frame: not its parent, and not one another screen already has.
    const id = r.nodeId;
    const free = id && id !== job.parentNodeId && !store.listJobs(job.runId).some((j) => j.nodeId === id);
    store.applyJobEvent(job.id, { type: 'completed', nodeId: free ? id : null }, limits);
  } else if (r.status === 'pending') store.applyJobEvent(job.id, { type: 'poll-pending' }, limits);
  else
    store.applyJobEvent(
      job.id,
      { type: 'failed', code: 'LMC-FIG-003', message: answer.text.slice(0, 200), retryable: true },
      limits,
    );
  return { lmcap: 'recorded', job: job.id, status: r.status };
}
