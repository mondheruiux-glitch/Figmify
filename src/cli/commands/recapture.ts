import { parseArgs } from 'node:util';
import { RunConfigSchema } from '../../config/schema.js';
import { daemonRequest } from '../../daemon/client.js';
import { AppError } from '../../errors.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

export async function recapture(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      run: { type: 'string' },
      jobs: { type: 'string' },
      incomplete: { type: 'boolean', default: false },
      'failed-verify': { type: 'boolean', default: false },
      'max-upload-mb': { type: 'string' },
    },
    strict: true,
  });
  if (!values.jobs && !values.incomplete && !values['failed-verify'])
    throw new AppError('LMC-RUN-002', 'pass --incomplete, --failed-verify or --jobs J1,J2');
  const { p, store, run, config } = openRun(values.run);
  try {
    // A page that stays over the run's upload cap (default 20 MB) can be retried with a higher cap, up to Figma's 50 MB.
    if (values['max-upload-mb'] !== undefined) {
      const mb = Number(values['max-upload-mb']);
      if (!Number.isFinite(mb) || mb < 1 || mb > 50)
        throw new AppError('LMC-CFG-001', '--max-upload-mb must be a number from 1 to 50');
      store.setRunConfig(
        run.id,
        RunConfigSchema.parse({
          ...config,
          run: { ...config.run, maxUploadBytes: Math.round(mb * 1_048_576) },
        }),
      );
      // A running daemon holds the run's old settings: make it read them again.
      await daemonRequest(p.socket, '/reset', {}).catch(() => undefined);
    }
    const wanted = new Set((values.jobs ?? '').split(',').filter(Boolean));
    const isIncomplete = (t: Record<string, number> | null) =>
      Boolean(t && ((t.placeholders ?? 0) > 0 || (t.skeletons ?? 0) > 0 || (t.hiddenContent ?? 0) > 0));
    // `--failed-verify` takes each screen once: a second identical failure needs a person.
    const retried = new Set(
      store.listEvents(run.id, 'verify.retried').flatMap((e) => (e.data?.jobs ?? []) as string[]),
    );
    const picked = store
      .listJobs(run.id)
      .filter((j) => j.status === 'completed' || j.status === 'failed')
      .filter(
        (j) =>
          wanted.has(j.id) ||
          (values.incomplete && isIncomplete(j.timings)) ||
          (values['failed-verify'] && j.verify?.ok === false && !retried.has(j.id)),
      );
    if (values['failed-verify'] && picked.length)
      store.event(run.id, 'verify.retried', { jobs: picked.map((j) => j.id) });
    for (const j of picked)
      store.applyJobEvent(j.id, { type: 'recapture' }, { maxAttempts: config.run.maxAttempts, maxPolls: 10 });
    if (picked.length && run.status !== 'active') store.setRunStatus(run.id, 'active');
    emit({ requeued: picked.length, jobs: picked.map((j) => j.id) });
  } finally {
    store.close();
  }
}
