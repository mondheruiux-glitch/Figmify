import { parseArgs } from 'node:util';
import { InspectResultSchema, verdict } from '../../figma/verify.js';
import { emit } from '../output.js';
import { jobLabel, openRun } from '../run-context.js';

export async function figmaVerified(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, json: { type: 'string' } },
    strict: true,
  });
  if (!values.json) throw new Error('usage: lmcap figma-verified [--run R] --json <inspect-result>');
  const rows = InspectResultSchema.parse(JSON.parse(values.json));
  const { store, run, config } = openRun(values.run);
  try {
    const vps = new Map(config.viewports.map((v) => [v.id, v]));
    const byNode = new Map(
      store
        .listJobs(run.id)
        .filter((j) => j.nodeId)
        .map((j) => [j.nodeId!, j]),
    );
    let checked = 0;
    let ok = 0;
    const failed: Array<{ job: string; label: string; reasons: string[] }> = [];
    store.tx(() => {
      for (const row of rows) {
        const job = byNode.get(row.id);
        if (!job) continue;
        const hadText = (job.timings?.hasText ?? 1) > 0;
        const v = verdict(row, hadText);
        store.setVerify(job.id, v);
        checked++;
        if (v.ok) ok++;
        else {
          const route = store.getRoute(job.routeId);
          const stateName =
            (job.stateKey && store.getState(run.id, job.routeId, job.stateKey)?.name) || job.stateKey;
          failed.push({
            job: job.id,
            label: jobLabel(route, vps.get(job.viewportId)!, stateName),
            reasons: v.reasons,
          });
        }
      }
    });
    emit({ checked, ok, failed });
  } finally {
    store.close();
  }
}
