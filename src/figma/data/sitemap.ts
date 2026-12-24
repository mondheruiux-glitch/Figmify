import { type RunConfig } from '../../config/schema.js';
import { type Store } from '../../store/db.js';
import { screenCodes } from '../../structure/areas.js';
import { routeInfos, type Blueprint } from '../../structure/blueprint.js';
import { clean } from '../../structure/spec.js';
import { buildCoverage } from '../../structure/coverage.js';
import { sitemapLayout } from '../../structure/sitemap-layout.js';
import { type Caps, routeTitle } from './shared.js';

export const completedFrame = (store: Store, runId: string) => {
  const jobs = store.listJobs(runId).filter((j) => j.status === 'completed' && j.nodeId);
  return {
    jobs,
    frame: (routeId: string, vp: string, state = '') =>
      jobs.find((j) => j.routeId === routeId && j.viewportId === vp && j.stateKey === state) ?? null,
  };
};

/** How a page nobody links to is shown on the Site map, from where it was found. */
export function originOf(
  r: { source: string; hidden: boolean; via: Array<{ click?: { label: string } }> | null },
  states: Array<{ source: string; name: string }>,
) {
  const label = clean(r.via?.at(-1)?.click?.label ?? '', 40);
  const origin =
    r.source === '404'
      ? '404'
      : !r.hidden
        ? ''
        : r.source === 'click'
          ? label
            ? `No link · opened by "${label}"`
            : 'No link · opened by a click'
          : r.source === 'mined'
            ? 'Router only'
            : 'No link · found outside the pages';
  const connector: 'solid' | 'dashed' | 'none' =
    r.source === 'click' ? 'dashed' : r.source === 'mined' || r.source === '404' ? 'none' : 'solid';
  return {
    origin,
    connector,
    views: states
      .filter((s) => s.source === 'click-view')
      .map((s) => clean(s.name.replace(/^\w+: /, ''), 30)),
  };
}

export function sitemapData(store: Store, runId: string, config: RunConfig, bp: Blueprint, caps?: Caps) {
  const codes = screenCodes(bp.areas);
  const { navOrder } = routeInfos(store, runId);
  const { frame } = completedFrame(store, runId);
  const first = config.viewports[0]!.id;
  const all = store.listRoutes(runId);
  const pageId = store.getFigmaNode(runId, 'page:sitemap');
  if (!pageId) throw new Error('organize structure step has not been bound');
  const layout = sitemapLayout(bp, (id) => {
    const r = store.getRoute(id);
    return {
      path: r.template.slice(0, 60),
      title: routeTitle(store, id),
      code: codes.get(id)!,
      templateCount: all.filter((x) => x.template === r.template).length,
      inNav: navOrder.includes(id),
      role: bp.roles[id] ?? 'content',
      link: frame(id, first)?.nodeId ?? null,
      ...originOf(r, store.listStates(runId, id)),
      size: (() => {
        const j = frame(id, first);
        const f = j ? store.getScreenFacts(j.id) : null;
        return f ? { w: f.docW, h: f.docH } : null;
      })(),
    };
  });
  const gaps = buildCoverage(store, runId, config, bp).notCaptured;
  return {
    mode: 'sitemap' as const,
    runId,
    pageId,
    previews: config.organize.thumbnails && (caps?.export ?? false),
    ...layout,
    // The last column: what was not captured, at most 30 lines; the Read me holds the rest.
    notCaptured: {
      items: gaps.slice(0, 30).map((g) => ({ label: g.label, reason: clean(g.reason, 80) })),
      more: Math.max(0, gaps.length - 30),
    },
  };
}
