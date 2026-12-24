import { RunConfigSchema, type RunConfig } from '../config/schema.js';
import type { Viewport } from '../config/viewports.js';
import { AppError } from '../errors.js';
import { paths, type Paths } from '../paths.js';
import { Store, type RouteRow, type RunRow } from '../store/db.js';

export interface RunContext {
  p: Paths;
  store: Store;
  run: RunRow;
  config: RunConfig;
}

export function openRun(runId?: string): RunContext {
  const p = paths();
  const store = new Store(p.db);
  const run = runId ? store.getRun(runId) : store.latestRun();
  if (!run) throw new AppError('LMC-RUN-001');
  return { p, store, run, config: RunConfigSchema.parse(run.config) };
}

export type RecordItem =
  | { job: string; kind: 'completed'; nodeId: string | null }
  | { job: string; kind: 'pending' }
  | { job: string; kind: 'failed'; message: string };

const JOB = /^j_[0-9a-f]{10}$|^j_[A-Za-z0-9_]+$/;

export function parseRecordArgs(args: string[]): RecordItem[] {
  return args.map((a) => {
    const eq = a.indexOf('=');
    const job = a.slice(0, eq);
    const rest = a.slice(eq + 1);
    if (eq < 1 || !JOB.test(job)) throw new AppError('LMC-RUN-002', `bad item "${a.slice(0, 40)}"`);
    const [kind, ...tail] = rest.split(':');
    const value = tail.join(':');
    if (kind === 'completed') {
      if (value && !/^\d+:\d+$/.test(value))
        throw new AppError('LMC-RUN-002', `bad node id "${value.slice(0, 20)}"`);
      return { job, kind, nodeId: value || null };
    }
    if (kind === 'pending') return { job, kind };
    if (kind === 'failed') return { job, kind, message: value.slice(0, 200) || 'figma reported failure' };
    throw new AppError('LMC-RUN-002', `bad status "${kind}"`);
  });
}

export function parsePairs(args: string[]): Array<{ jobId: string; captureId: string }> {
  return args.map((a) => {
    const [jobId, captureId] = a.split('=');
    if (!jobId || !captureId || !JOB.test(jobId))
      throw new AppError('LMC-RUN-002', `bad pair "${a.slice(0, 40)}"`);
    return { jobId, captureId };
  });
}

/** Page title without the site suffix ("Pricing | Shop" → "Pricing"), else the path. Never more than 60 chars. */
export function routeName(r: RouteRow): string {
  const t = r.title?.split(/\s+[|–—-]\s+/)[0]?.trim();
  return (t || new URL(r.canonical).pathname || '/').slice(0, 60);
}

export const jobLabel = (r: RouteRow, vp: Viewport, stateKey: string) =>
  [routeName(r), vp.label, stateKey].filter(Boolean).join(' · ');
