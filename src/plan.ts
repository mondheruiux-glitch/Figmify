import type { RunConfig } from './config/schema.js';
import type { ResponsiveSkip } from './responsive/planner.js';
import type { RouteRow, StateRow, Store } from './store/db.js';

export function unchangedRoutes(
  store: Store,
  prevRunId: string,
  routes: RouteRow[],
): Map<string, { jobIds: string[]; nodeIds: string[] }> {
  const prevByCanonical = new Map(store.listRoutes(prevRunId, 'keep').map((r) => [r.canonical, r]));
  const prevJobs = store.listJobs(prevRunId);
  const out = new Map<string, { jobIds: string[]; nodeIds: string[] }>();
  for (const r of routes) {
    const prev = prevByCanonical.get(r.canonical);
    if (!prev || !r.structureHash || !r.textHash) continue;
    if (prev.structureHash === r.structureHash && prev.textHash === r.textHash) {
      const done = prevJobs.filter((j) => j.routeId === prev.id && j.status === 'completed');
      out.set(r.canonical, {
        jobIds: done.map((j) => j.id),
        nodeIds: done.map((j) => j.nodeId).filter((x): x is string => Boolean(x)),
      });
    }
  }
  return out;
}

/** One job per kept route per screen size, in route order then size order, marking duplicate responsive sizes skipped. */
export function planJobs(
  store: Store,
  runId: string,
  config: RunConfig,
  skips: ResponsiveSkip[] = [],
  unchanged: Set<string> = new Set(),
): { jobs: number; skipped: number; unchanged: number } {
  const limits = { maxAttempts: config.run.maxAttempts, maxPolls: 10 };
  let ord = 0;
  let jobs = 0;
  let skipped = 0;
  let unchangedCount = 0;
  for (const route of store.listRoutes(runId, 'keep')) {
    if (unchanged.has(route.canonical)) {
      unchangedCount++;
      continue;
    }
    const ids = new Map<string, string>();
    for (const vp of config.viewports) {
      const job = store.ensureJob(runId, route.id, vp.id, '', ord++);
      ids.set(vp.id, job.id);
      jobs++;
    }
    for (const s of skips.filter((x) => x.routeCanonical === route.canonical)) {
      const id = ids.get(s.drop);
      if (id && store.getJob(id).status === 'queued') {
        store.applyJobEvent(
          id,
          {
            type: 'skip',
            reason: `same-layout-as-${s.keep}@${s.similarity}`,
            duplicateOf: ids.get(s.keep) ?? null,
          },
          limits,
        );
        skipped++;
      }
    }
  }
  return { jobs, skipped, unchanged: unchangedCount };
}

/** Plans one job per state × viewport (for viewports that exist in config and weren't skipped as duplicates). */
export function planStateJobs(
  store: Store,
  runId: string,
  config: RunConfig,
  viewportsFor: (s: StateRow) => string[] = (s) => s.viewports ?? config.interactions.viewports,
): { jobs: number } {
  const existingJobs = store.listJobs(runId);
  let ord = existingJobs.reduce((m, j) => Math.max(m, j.ord + 1), 0);
  let jobs = 0;
  const validVps = new Set(config.viewports.map((v) => v.id));
  for (const route of store.listRoutes(runId, 'keep')) {
    const skippedVps = new Set(
      existingJobs
        .filter((j) => j.routeId === route.id && j.stateKey === '' && j.status === 'skipped')
        .map((j) => j.viewportId),
    );
    for (const s of store.listStates(runId, route.id)) {
      for (const vpId of viewportsFor(s)) {
        if (!validVps.has(vpId) || skippedVps.has(vpId)) continue;
        store.ensureJob(runId, route.id, vpId, s.key, ord++);
        jobs++;
      }
    }
  }
  return { jobs };
}
