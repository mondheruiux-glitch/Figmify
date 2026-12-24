import { parseArgs } from 'node:util';
import { daemonRequest, ensureDaemon } from '../../daemon/client.js';
import type { CaptureOutcome } from '../../daemon/server.js';
import { assertCaptureId, loadContract } from '../../figma/contract.js';
import { emit } from '../output.js';
import { openRun, parsePairs } from '../run-context.js';

export const CAPTURE_BASE_MS = 10 * 60_000;
export const CAPTURE_PER_JOB_MS = 6 * 60_000;

export async function capture(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { run: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  const contract = loadContract();
  const pairs = parsePairs(positionals);
  for (const pr of pairs) assertCaptureId(contract, pr.captureId);
  const { p, run, store } = openRun(values.run);
  store.event(run.id, 'figma.calls', { tickets: pairs.length });
  store.close();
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
