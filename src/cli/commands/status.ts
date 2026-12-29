import { captureCalls } from '../../figma/call-budget.js';
import { etaOf } from '../../eta.js';
import { parseArgs } from 'node:util';
import { emit } from '../output.js';
import { jobLabel, openRun } from '../run-context.js';

function pct(vals: number[], p: number): number | null {
  if (!vals.length) return null;
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
}

export async function status(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, routes: { type: 'boolean', default: false } },
    strict: true,
  });
  const { store, run, config } = openRun(values.run);
  try {
    store.recoverStale(run.id, config.run.captureTimeoutMs + 120_000, {
      maxAttempts: config.run.maxAttempts,
      maxPolls: 10,
    });
    const vps = new Map(config.viewports.map((v) => [v.id, v]));
    const jobs = store.listJobs(run.id);
    const labelFor = (j: (typeof jobs)[number]) => {
      const route = store.getRoute(j.routeId);
      const stateName = (j.stateKey && store.getState(run.id, j.routeId, j.stateKey)?.name) || j.stateKey;
      return jobLabel(route, vps.get(j.viewportId)!, stateName);
    };
    const failed = jobs
      .filter((j) => j.status === 'failed')
      .slice(0, 20)
      .map((j) => ({ job: j.id, label: labelFor(j), code: j.errorCode }));
    const incomplete = jobs
      .filter(
        (j) =>
          (j.status === 'completed' || j.status === 'submitted') &&
          j.timings &&
          ((j.timings.placeholders ?? 0) > 0 ||
            (j.timings.skeletons ?? 0) > 0 ||
            (j.timings.hiddenContent ?? 0) > 0),
      )
      .slice(0, 20)
      .map((j) => ({
        job: j.id,
        label: labelFor(j),
        placeholders: j.timings!.placeholders ?? 0,
        skeletons: j.timings!.skeletons ?? 0,
        hiddenContent: j.timings!.hiddenContent ?? 0,
      }));
    const navs = jobs.map((j) => j.timings?.navMs).filter((x): x is number => typeof x === 'number');
    const readys = jobs.map((j) => j.timings?.readyMs).filter((x): x is number => typeof x === 'number');
    const caps = jobs.map((j) => j.timings?.captureMs).filter((x): x is number => typeof x === 'number');
    const ups = jobs
      .map((j) => j.timings?.uploadBytes)
      .filter((x): x is number => typeof x === 'number' && x > 0);
    const mb = (b: number | null) => (b === null ? null : Math.round(b / 100_000) / 10);
    // Sent over the run's upload budget: they arrived, but Figma opens them slowly.
    const large = store
      .listEvents(run.id, 'job.large')
      .slice(-20)
      .flatMap((e) => {
        const j = jobs.find((x) => x.id === e.data?.job);
        return j ? [{ job: j.id, label: labelFor(j), mb: mb(Number(e.data?.bytes)) }] : [];
      });
    const notCaptured = (store.listEvents(run.id, 'coverage').at(-1)?.data?.notes ?? []) as string[];
    const allRoutes = store.listRoutes(run.id);
    const skippedRoutes = allRoutes.filter((r) => r.status === 'skipped').length;
    const verifiedJobs = jobs.filter((j) => j.verify);
    const unchangedEvents = store.listEvents(run.id, 'route.unchanged');
    emit({
      ...(notCaptured.length ? { notCaptured: notCaptured.slice(0, 30) } : {}),
      run: run.id,
      status: run.status,
      progress: store.progress(run.id),
      ...(etaOf(jobs) ? { eta: etaOf(jobs) } : {}),
      failed,
      incomplete,
      ...(large.length ? { large } : {}),
      media: {
        pictures: jobs.reduce((n, j) => n + (j.timings?.mediaPictures ?? 0), 0),
        empty: jobs.reduce((n, j) => n + (j.timings?.mediaEmpty ?? 0), 0),
      },
      ...(unchangedEvents.length
        ? {
            unchanged: unchangedEvents.slice(0, 50).map((e) => ({
              canonical: e.data?.canonical,
              nodeIds: e.data?.nodeIds ?? [],
            })),
          }
        : {}),
      ...(verifiedJobs.length
        ? {
            verify: {
              checked: verifiedJobs.length,
              ok: verifiedJobs.filter((j) => j.verify!.ok).length,
              failed: verifiedJobs
                .filter((j) => !j.verify!.ok)
                .slice(0, 20)
                .map((j) => ({ job: j.id, label: labelFor(j), reasons: j.verify!.reasons })),
            },
          }
        : {}),
      skippedRoutes,
      figmaCalls: captureCalls(store, run.id),
      lightened: {
        flattenedBlocks: jobs.reduce((n, j) => n + (j.timings?.flattened ?? 0), 0),
        imagesShrunk: jobs.reduce((n, j) => n + (j.timings?.imagesShrunk ?? 0), 0),
        levelRaised: jobs.filter((j) => j.lightenLevel > 0).length,
      },
      uploadMb: {
        p50: mb(pct(ups, 50)),
        max: mb(ups.length ? Math.max(...ups) : null),
      },
      timings: {
        p50: { navMs: pct(navs, 50), readyMs: pct(readys, 50), captureMs: pct(caps, 50) },
        p95: { navMs: pct(navs, 95), readyMs: pct(readys, 95), captureMs: pct(caps, 95) },
      },
      ...(values.routes
        ? {
            routes: allRoutes.slice(0, 200).map((r) => ({
              path: new URL(r.canonical).pathname,
              status: r.status,
              skipReason: r.skipReason,
              duplicateOf: r.duplicateOf ? new URL(r.duplicateOf).pathname : null,
            })),
          }
        : {}),
    });
  } finally {
    store.close();
  }
}
