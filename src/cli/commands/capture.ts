import { parseArgs } from 'node:util';
import { daemonRequest, ensureDaemon } from '../../daemon/client.js';
import type { CaptureOutcome } from '../../daemon/server.js';
import { assertCaptureId, loadContract } from '../../figma/contract.js';
import { ticketPairs } from '../../relay/captures.js';
import { emit } from '../output.js';
import { openRun, parsePairs } from '../run-context.js';

export const CAPTURE_BASE_MS = 10 * 60_000;
export const CAPTURE_PER_JOB_MS = 6 * 60_000;

/** lmcap capture --run R [JOB=CAPTURE_ID …]: uploads the pages Figma gave tickets for. */
export async function capture(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { run: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  const contract = loadContract();
  const given = parsePairs(positionals);
  const { p, run, store } = openRun(values.run);
  // Without pairs: the tickets the hook recorded (it has counted those calls already).
  const pairs = given.length ? given : ticketPairs(store, run.id);
  for (const pr of pairs) assertCaptureId(contract, pr.captureId);
  if (given.length) store.event(run.id, 'figma.calls', { tickets: given.length });
  store.close();
  if (!pairs.length) return emit({ submitted: [], failed: [] });
  await ensureDaemon(p);
  // Each job may settle, lighten, retry and upload up to 50 MB at a slow link: give each its own budget,
  // so a batch of large pages does not outlast a flat client timeout while the daemon is still working.
  const { results } = await daemonRequest<{ results: CaptureOutcome[] }>(
    p.socket,
    '/capture',
    { runId: run.id, pairs },
    CAPTURE_BASE_MS + pairs.length * CAPTURE_PER_JOB_MS,
  );
  emit({
    submitted: results.filter((r) => r.ok).map((r) => r.job),
    failed: results
      .filter((r) => !r.ok)
      .map((r) => ({ job: r.job, code: r.code, retry: Boolean(r.retryable) })),
  });
}
