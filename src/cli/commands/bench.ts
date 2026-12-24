import { parseArgs } from 'node:util';
import type { JobRow, RunRow, Store } from '../../store/db.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

export function percentiles(values: number[], ps: number[] = [50, 95]): Record<string, number> {
  if (!values.length) return {};
  const sorted = [...values].sort((a, b) => a - b);
  const out: Record<string, number> = {};
  for (const p of ps) {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    out[`p${p}`] = Number(sorted[idx]!.toFixed(2));
  }
  return out;
}

export function computeBench(store: Store, run: RunRow) {
  const jobs: JobRow[] = store.listJobs(run.id);
  const events = store.listEvents(run.id);
  const submittedAt = new Map<string, number>();
  const latenciesS: number[] = [];
  for (const ev of events) {
    const id = typeof ev.data?.job === 'string' ? ev.data.job : undefined;
    if (!id) continue;
    const ts = Date.parse(ev.at);
    if (ev.kind === 'job.submitted') submittedAt.set(id, ts);
    else if (ev.kind === 'job.completed') {
      const start = submittedAt.get(id);
      if (start !== undefined && ts >= start) latenciesS.push((ts - start) / 1000);
    }
  }
  const num = (fn: (j: JobRow) => number | undefined) =>
    jobs.map(fn).filter((x): x is number => typeof x === 'number' && x >= 0);

  const times = events.map((e) => Date.parse(e.at)).filter((t) => !Number.isNaN(t));
  const startMs = Date.parse(run.createdAt);
  const endMs = times.length ? Math.max(...times) : startMs;
  const wallMinutes = Number(Math.max(0.01, (endMs - startMs) / 60_000).toFixed(2));
  const completed = jobs.filter((j) => j.status === 'completed').length;

  return {
    run: run.id,
    jobs: jobs.length,
    completed,
    navMs: percentiles(num((j) => j.timings?.navMs)),
    readyMs: percentiles(num((j) => j.timings?.readyMs)),
    captureMs: percentiles(num((j) => j.timings?.captureMs)),
    uploadMB: percentiles(
      num((j) =>
        j.timings?.uploadBytes && j.timings.uploadBytes > 0
          ? j.timings.uploadBytes / (1024 * 1024)
          : undefined,
      ),
    ),
    figmaLatencyS: percentiles(latenciesS),
    pollsPerScreen: percentiles(jobs.filter((j) => j.status === 'completed').map((j) => j.polls)),
    wallMinutes,
    screensPerMinute: Number((completed / wallMinutes).toFixed(2)),
  };
}

export async function bench(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' } },
    strict: true,
  });
  const { store, run } = openRun(values.run);
  try {
    emit(computeBench(store, run));
  } finally {
    store.close();
  }
}
