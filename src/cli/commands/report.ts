import { parseArgs } from 'node:util';
import { pageList } from '../../figma/organize-data.js';
import { loadBlueprint } from '../../structure/blueprint.js';
import { buildCoverage } from '../../structure/coverage.js';
import type { RunConfig } from '../../config/schema.js';
import type { RunRow, Store } from '../../store/db.js';
import { caseStudyOf } from '../../case-study/state.js';
import { describeCheck } from '../../figma/audit.js';
import { auditOf, openSteps, unfinishedSteps } from '../../relay/driver.js';
import { emit } from '../output.js';
import { jobLabel, openRun } from '../run-context.js';

/** Figma link to one node: `0:12` becomes `node-id=0-12`. */
export function nodeLink(fileUrl: string, fileKey: string, nodeId: string): string {
  let base: URL;
  try {
    base = new URL(fileUrl);
  } catch {
    base = new URL(`https://www.figma.com/design/${fileKey}`);
  }
  const parts = base.pathname.split('/').filter(Boolean);
  // Keep the file's own path (design/<key>/<name>); drop everything else the user pasted.
  const path =
    parts.length >= 2 ? `/${parts.slice(0, parts[2] === 'branch' ? 5 : 3).join('/')}` : `/design/${fileKey}`;
  return `${base.origin}${path}?node-id=${nodeId.replace(':', '-')}`;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function lastData(store: Store, runId: string, kind: string): Record<string, unknown> {
  return store.listEvents(runId, kind).at(-1)?.data ?? {};
}

export function buildReport(store: Store, run: RunRow, config: RunConfig) {
  {
    const jobs = store.listJobs(run.id);
    const nodes = store.listFigmaNodes(run.id);
    const link = (id: string | undefined) =>
      id ? nodeLink(config.figma.fileUrl, config.figma.fileKey, id) : undefined;

    // Pages, in the file's own order and with the file's own names.
    const bp = loadBlueprint(store, run.id, config);
    const pages = pageList(bp, config.design, caseStudyOf(store, run.id) !== null)
      .filter((p) => !['sep1', 'sep2', 'archive', 'inbox'].includes(p.key) && nodes[`page:${p.key}`])
      .map((p) => ({ name: p.name.slice(0, 60), link: link(nodes[`page:${p.key}`]) }));

    const tokens = lastData(store, run.id, 'design.tokens');
    const comps = lastData(store, run.id, 'organize.components');
    const kit = lastData(store, run.id, 'design.kit');
    const icons = lastData(store, run.id, 'organize.icons');
    const screens = jobs.filter((j) => j.status === 'completed').length;
    const states = jobs.filter((j) => j.status === 'completed' && j.stateKey).length;
    const routes = store.listRoutes(run.id);
    const hiddenRoutes = routes.filter((r) => r.status === 'keep' && r.hidden).length;

    // Gaps: what the capture could not do, with a reason and a fix; the same list the Read me shows.
    // At most 20 lines here, the rest stay in the Read me.
    const jobsOf = (x: (typeof jobs)[number]) => x.timings;
    const vps = new Map(config.viewports.map((v) => [v.id, v]));
    const label = (j: (typeof jobs)[number]) => {
      const route = store.getRoute(j.routeId);
      const stateName = (j.stateKey && store.getState(run.id, j.routeId, j.stateKey)?.name) || j.stateKey;
      return jobLabel(route, vps.get(j.viewportId)!, stateName);
    };
    const gaps: Array<{ label: string; reason: string; fix?: string }> = buildCoverage(
      store,
      run.id,
      config,
      bp,
    ).notCaptured.map((g) => ({ label: g.label, reason: g.reason, fix: g.fix }));
    for (const j of jobs.filter(
      (x) =>
        (x.status === 'completed' || x.status === 'submitted') &&
        ((jobsOf(x)?.placeholders ?? 0) > 0 || (jobsOf(x)?.hiddenContent ?? 0) > 0),
    ))
      gaps.push({ label: label(j).slice(0, 60), reason: 'some content captured as placeholder or hidden' });
    const open = openSteps({ store, run, config });
    if (open)
      gaps.unshift({
        label: `organizing stopped with ${open.left} steps left`,
        reason: open.stillEmpty.length ? `still empty: ${open.stillEmpty.join(', ')}` : 'not finished',
        fix: 'run lmcap organize-next and go on until finished:true',
      });
    for (const f of unfinishedSteps({ store, run, config }))
      gaps.push({
        label: `organize step ${f.step}`.slice(0, 60),
        reason: `did not finish (${f.code})`,
        fix: 'run lmcap organize-next --again',
      });
    const shownGaps = gaps.slice(0, 20);

    // What this Figma file or plan did not allow (seen by the structure step).
    const caps = (lastData(store, run.id, 'organize.structure').caps ?? {}) as Record<string, boolean>;
    const unavailable = ['annotations', 'reactions', 'devStatus'].filter((c) => caps[c] === false);

    const done = store.listEvents(run.id, 'organize.done').length > 0;
    const followUps: string[] = [];
    if (nodes.cover) followUps.push('In Figma, set the Cover frame as the file thumbnail (right-click it).');
    if (num(tokens && Object.keys((tokens.variables as object) ?? {}).length) > 0)
      followUps.push('To use the tokens in other files, publish this file as a library.');
    if (gaps.some((g) => g.reason.includes('login')))
      followUps.push('Some pages need a login: run lmcap login, then capture those pages again.');

    const audit = auditOf({ store, run, config });

    return {
      run: run.id,
      status: run.status,
      organized: done,
      file: { key: config.figma.fileKey, link: config.figma.fileUrl },
      pages,
      counts: {
        screens,
        states,
        ...(hiddenRoutes ? { hiddenScreens: hiddenRoutes } : {}),
        flows: bp.flows.length,
        variables: Object.keys((tokens.variables as object) ?? {}).length,
        textStyles: Object.keys((tokens.textStyles as object) ?? {}).length,
        effectStyles: Object.keys((tokens.effectStyles as object) ?? {}).length,
        components: num(comps.components) + num(kit.variants),
        componentSets: num(comps.sets) + num(kit.sets),
        icons: num(icons.icons),
      },
      ...(unavailable.length ? { unavailable } : {}),
      // The finished file against its limits: what is broken first, each with links to a few layers.
      audit: audit
        ? {
            ok: audit.ok,
            passed: audit.passed,
            of: audit.of,
            problems: audit.checks
              .filter((c) => !c.ok)
              .map((c) => ({ level: c.level, problem: describeCheck(c), look: c.at.map((id) => link(id)) })),
          }
        : null,
      gaps: shownGaps,
      ...(gaps.length > shownGaps.length ? { moreGaps: gaps.length - shownGaps.length } : {}),
      followUps,
    };
  }
}

export async function report(argv: string[]): Promise<void> {
  const { values } = parseArgs({ args: argv, options: { run: { type: 'string' } }, strict: true });
  const { store, run, config } = openRun(values.run);
  try {
    emit(buildReport(store, run, config));
  } finally {
    store.close();
  }
}
