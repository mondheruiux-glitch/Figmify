import { type RunConfig } from '../../config/schema.js';
import { currentKit } from '../../design/kit-state.js';
import { type Kit } from '../../design/kit-types.js';
import { type Store } from '../../store/db.js';
import { screenCodes } from '../../structure/areas.js';
import { routeInfos, type Blueprint } from '../../structure/blueprint.js';
import {
  clean,
  describeSteps,
  frameName,
  hotspotsFor,
  triggerHotspots,
  layoutBreakpoints,
  ROLE_PURPOSE,
  specRows,
  viaOf,
  type Neighbor,
} from '../../structure/spec.js';
import { normalizeUrl } from '../../url/normalize.js';
import { type Caps, ORGANIZE, pageKeyOf, routeTitle } from './shared.js';

/** The CSS selector of the control a state's first step clicks. */
export const openerOf = (steps: Array<Record<string, unknown>>): string | null => {
  const first = steps[0] as { click?: { css?: string } } | undefined;
  return first?.click?.css ?? null;
};

const viaFor = (e: { region: string; cta: boolean }): Neighbor['via'] => viaOf(e);

/** routeId of a kept page for a canonical URL, following duplicates and sampled-out template pages. */
export function routeResolver(store: Store, runId: string) {
  const all = store.listRoutes(runId);
  const keptByCanonical = new Map(all.filter((r) => r.status === 'keep').map((r) => [r.canonical, r.id]));
  const keptByTemplate = new Map<string, string>();
  for (const r of all)
    if (r.status === 'keep' && !keptByTemplate.has(r.template)) keptByTemplate.set(r.template, r.id);
  const map = new Map<string, string>();
  for (const r of all) {
    const id =
      r.status === 'keep'
        ? r.id
        : (r.duplicateOf && keptByCanonical.get(r.duplicateOf)) ||
          (r.skipReason === 'template-sample-limit' ? keptByTemplate.get(r.template) : undefined);
    if (id) map.set(r.canonical, id);
  }
  return (canonical: string) => map.get(canonical) ?? null;
}

/** Share of this area's layers that the bind step linked to tokens, from its latest result. */
function designCoverage(store: Store, runId: string, areaId: string) {
  const e = store
    .listEvents(runId, 'design.bind')
    .filter((x) => x.data?.areaKey === `area:${areaId}`)
    .at(-1);
  if (!e?.data) return null;
  let bound = 0;
  let total = 0;
  for (const k of ['fills', 'strokes', 'spacing', 'radius', 'text', 'effects']) {
    const pair = e.data[k] as [number, number] | undefined;
    if (pair) {
      bound += pair[0];
      total += pair[1];
    }
  }
  return { bound, total, sheet: store.getFigmaNode(runId, 'tokens:sheet') };
}

/** Kit sets that have a variant built from, or used by, one of these frames. */
function kitSetsOn(kit: Kit | null, frames: Array<string | null>): string[] {
  if (!kit) return [];
  const here = new Set(frames.filter((f): f is string => !!f));
  return kit.sets
    .filter((s) => s.variants.some((v) => (v.uses ?? []).some((u) => here.has(u.frameId))))
    .map((s) => s.name);
}

export function areaData(
  store: Store,
  runId: string,
  config: RunConfig,
  bp: Blueprint,
  areaId: string,
  caps: Caps,
  categories: Record<string, string>,
) {
  const area = bp.areas.find((a) => a.id === areaId);
  if (!area) throw new Error(`unknown area ${areaId}`);
  const codes = screenCodes(bp.areas);
  const areaOf = new Map(bp.areas.flatMap((a) => a.routes.map((r) => [r, a] as const)));
  const pageId = store.getFigmaNode(runId, `page:${pageKeyOf(bp, area.id)}`);
  if (!pageId) throw new Error('organize structure step has not been bound');
  const jobs = store.listJobs(runId).filter((j) => j.status === 'completed' && j.nodeId);
  // A header or footer state captured on another page: `route/state` to the screen that shows it.
  const sharedNodes = new Map<string, string>();
  for (const c of store.listCoverage(runId)) {
    if (c.reason !== 'shared' || !c.detail) continue;
    const d = c.detail as {
      on: { routeId: string; key: string };
      others: Array<{ routeId: string; key: string }>;
      viewport: string;
    };
    const node = jobs.find(
      (j) => j.routeId === d.on.routeId && j.stateKey === d.on.key && j.viewportId === d.viewport,
    )?.nodeId;
    if (!node) continue;
    for (const x of d.others) {
      const k = `${x.routeId}/${x.key}`;
      if (!sharedNodes.has(k)) sharedNodes.set(k, node);
    }
  }
  const first = config.viewports[0]!.id;
  const frameOf = (routeId: string, vp: string, state = '') =>
    jobs.find((j) => j.routeId === routeId && j.viewportId === vp && j.stateKey === state)?.nodeId ?? null;
  const samePage = (routeId: string) => bp.layout === 'single' || areaOf.get(routeId)?.id === area.id;
  const links = routeInfos(store, runId).edges; // sampled-out pages folded into their kept page
  const clickEdges = links.filter((e) => e.kind === 'click' && e.triggerKey);
  const vps = new Map(config.viewports.map((v) => [v.id, v]));
  const date = store.getRun(runId).createdAt.slice(0, 10);
  const kitNow = config.design.kit ? currentKit(store, runId, config).kit : null;
  const status = 'Captured · as built';
  const resolve = routeResolver(store, runId);
  const allRoutes = store.listRoutes(runId);
  const neighbor = (id: string, via: Neighbor['via']): Neighbor => ({
    code: codes.get(id) ?? '—',
    title: routeTitle(store, id),
    nodeId: frameOf(id, first),
    via,
  });
  const uniq = (pairs: Array<[string, Neighbor]>) => [...new Map(pairs).values()];

  return {
    mode: 'area' as const,
    runId,
    areaKey: `area:${area.id}`,
    pageId,
    ...ORGANIZE,
    features: {
      specCards: config.organize.specCards,
      annotations: config.organize.annotations && caps.annotations,
      hotspots: config.organize.hotspots && caps.reactions,
      starts: caps.reactions,
      markReady: config.organize.markReady && caps.devStatus,
    },
    categories,
    starts: [
      // The first frame of each flow starting on this area's page, named after the flow.
      ...bp.flows.flatMap((f, fi) => {
        const s0 = f.steps[0];
        if (!s0 || !area.routes.includes(s0.route)) return [];
        const nodeId = frameOf(s0.route, first, s0.state);
        return nodeId ? [{ nodeId, name: clean(`F${fi + 1} ${f.name}`, 60) }] : [];
      }),
      ...area.routes.slice(0, 1).flatMap((id) =>
        config.viewports
          .map((v) => ({
            nodeId: frameOf(id, v.id),
            name: `${codes.get(id)} ${routeTitle(store, id)} · ${v.label}`.slice(0, 60),
          }))
          .filter((s): s is { nodeId: string; name: string } => !!s.nodeId),
      ),
    ].filter((s, i, all) => all.findIndex((o) => o.nodeId === s.nodeId) === i),
    routes: area.routes.flatMap((id) => {
      const sectionId = store.getFigmaNode(runId, `section:${id}`);
      if (!sectionId) return [];
      const route = store.getRoute(id);
      const code = codes.get(id)!;
      const title = routeTitle(store, id);
      const own = jobs.filter((j) => j.routeId === id);
      const states = store.listStates(runId, id);
      const main = own.find((j) => j.stateKey === '' && j.viewportId === first) ?? own[0];
      const tpl = allRoutes.filter((r) => r.template === route.template);
      const inbound = uniq(
        links.filter((e) => e.to === id && e.from !== id).map((e) => [e.from, neighbor(e.from, viaFor(e))]),
      );
      const outbound = uniq(
        links.filter((e) => e.from === id && e.to !== id).map((e) => [e.to, neighbor(e.to, viaFor(e))]),
      );
      const t = main?.timings;
      return [
        {
          sectionId,
          code,
          title,
          status,
          rows: specRows({
            code,
            title,
            url: route.canonical,
            area: area.name,
            role: bp.roles[id] ?? 'content',
            template: route.template,
            templateCount: tpl.length,
            templateCaptured: tpl.filter((r) => r.status === 'keep').length,
            sizes: [...new Set(own.map((j) => vps.get(j.viewportId)?.label ?? j.viewportId))],
            breakpoints: layoutBreakpoints(route.breakpoints),
            states: states.map((s) => ({
              name: s.name,
              nodeId:
                own.find((j) => j.stateKey === s.key)?.nodeId ?? sharedNodes.get(`${id}/${s.key}`) ?? null,
            })),
            inbound,
            outbound,
            facts: main ? store.getScreenFacts(main.id) : null,
            design: designCoverage(store, runId, area.id),
            kit: kitSetsOn(
              kitNow,
              own.map((j) => j.nodeId),
            ),
            capturedAt: date,
            incomplete: t
              ? {
                  placeholders: t.placeholders ?? 0,
                  skeletons: t.skeletons ?? 0,
                  hiddenContent: t.hiddenContent ?? 0,
                }
              : null,
            flattened: own.reduce((n, j) => Math.max(n, j.timings?.flattened ?? 0), 0),
            note: bp.notes[id] ?? null,
            status,
          }),
          frames: own.map((j) => {
            const vp = vps.get(j.viewportId);
            const label = vp?.label ?? j.viewportId;
            const state = states.find((s) => s.key === j.stateKey);
            const sf = store.getScreenFacts(j.id);
            const target = (href: string) => {
              const c = normalizeUrl(href, route.canonical, {
                hashRouting: config.scope.hashRouting,
              })?.canonical;
              const to = c ? resolve(c) : null;
              return to && to !== id && samePage(to) ? frameOf(to, j.viewportId) : null;
            };
            const isMain = j.stateKey === '' && j.viewportId === first;
            // Links first, then buttons that lead to another page or open a state of this one.
            const hotspotsOf = (
              facts: NonNullable<typeof sf>,
              width: number,
              to: (href: string) => string | null,
              vpId: string,
            ) => {
              const links = hotspotsFor(facts, width, to, 40);
              const targets = new Map<string, { to: string; label: string }>();
              for (const e of clickEdges.filter((c) => c.from === id)) {
                const dest = e.to !== id && samePage(e.to) ? frameOf(e.to, vpId) : null;
                if (dest && e.triggerKey)
                  targets.set(e.triggerKey, { to: dest, label: clean(e.trigger ?? '', 60) });
              }
              for (const st of states) {
                const dest = frameOf(id, vpId, st.key);
                const key = openerOf(st.steps);
                if (dest && key) targets.set(key, { to: dest, label: clean(st.name, 60) });
              }
              const seen = new Set(links.map((h) => `${h.x},${h.y},${h.w},${h.h}`));
              const more = triggerHotspots(facts, width, targets).filter(
                (h) => !seen.has(`${h.x},${h.y},${h.w},${h.h}`),
              );
              return [...links, ...more].slice(0, 40);
            };
            const annotations = [
              {
                category: 'Screen',
                md: `**${code} ${clean(title, 40)}** · ${label}${state ? ` · ${clean(state.name, 30)}` : ''}\n${route.canonical}\n${(ROLE_PURPOSE[bp.roles[id] ?? 'content'] ?? '').split('. ')[0]}.`,
              },
              ...(isMain && route.breakpoints?.length
                ? [
                    {
                      category: 'Responsive',
                      md: `Layout changes at ${layoutBreakpoints(route.breakpoints)
                        .map((b) => `${b}px`)
                        .join(', ')}`,
                    },
                  ]
                : []),
              ...(state
                ? [
                    {
                      category: 'Interaction',
                      md: `State "${clean(state.name, 30)}": ${describeSteps(state.steps)}`,
                    },
                  ]
                : []),
              ...(isMain && bp.notes[id] ? [{ category: 'Dev note', md: clean(bp.notes[id]!, 200) }] : []),
            ];
            return {
              nodeId: j.nodeId!,
              name: frameName(code, title, label, state?.name ?? ''),
              annotations,
              hotspots:
                sf && j.stateKey === '' && vp
                  ? hotspotsOf(sf, Math.max(vp.width, sf.docW), target, j.viewportId)
                  : [],
            };
          }),
        },
      ];
    }),
  };
}
