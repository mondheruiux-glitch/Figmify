import { AppError } from '../../errors.js';
import { captureCalls } from '../../figma/call-budget.js';
import { parseArgs } from 'node:util';
import { loadContract } from '../../figma/contract.js';
import { emit } from '../output.js';
import { openRun, parseRecordArgs } from '../run-context.js';

export async function record(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { run: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  // `rate-limit` stands for calls Figma refused: what was answered is still recorded.
  const limited = positionals.includes('rate-limit');
  const items = parseRecordArgs(positionals.filter((a) => a !== 'rate-limit'));
  const { store, run, config } = openRun(values.run);
  const limits = { maxAttempts: config.run.maxAttempts, maxPolls: loadContract().maxPolls };
  const counts = { recorded: 0, completed: 0, pending: 0, failed: 0 };
  try {
    for (const it of items) {
      if (it.kind === 'completed')
        store.applyJobEvent(it.job, { type: 'completed', nodeId: it.nodeId }, limits);
      else if (it.kind === 'pending') store.applyJobEvent(it.job, { type: 'poll-pending' }, limits);
      else
        store.applyJobEvent(
          it.job,
          { type: 'failed', code: 'LMC-FIG-003', message: it.message, retryable: true },
          limits,
        );
      counts.recorded++;
      counts[it.kind]++;
    }
    if (items.length) store.event(run.id, 'figma.calls', { polls: items.length });
    if (!limited) return emit(counts);
    store.event(run.id, 'figma.limited');
    emit({
      ...counts,
      stop: true,
      code: 'LMC-FIG-006',
      message: new AppError('LMC-FIG-006').message,
      progress: store.progress(run.id),
      figmaCalls: captureCalls(store, run.id),
    });
  } finally {
    store.close();
  }
}
