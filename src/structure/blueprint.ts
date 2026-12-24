import { z } from 'zod';
import type { RunConfig } from '../config/schema.js';
import { AppError } from '../errors.js';
import type { Store } from '../store/db.js';
import { buildAreas, displayName, screenCodes } from './areas.js';
import { resolveFlowsDetailed } from './flows.js';
import { collectionParents, roleOf } from './roles.js';
import { siteKind } from './site-kind.js';
import { ROLES, SITE_KINDS, type Edge, type RouteInfo } from './types.js';
import { routePath } from '../url/normalize.js';

export const BlueprintSchema = z.object({
  version: z.literal(1),
  kind: z.enum(SITE_KINDS),
  layout: z.enum(['single', 'per-area']),
  areas: z
    .array(
      z.object({
        id: z.string().regex(/^a\d+$/),
        name: z.string().trim().min(1).max(40),
        routes: z.array(z.string()).min(1),
      }),
    )
    .min(1)
    .max(20),
  flows: z
    .array(
      z.object({
        id: z.string().regex(/^f\d+$/),
        name: z.string().trim().min(1).max(40),
        steps: z
          .array(
            z.object({
              route: z.string(),
              state: z.string().default(''),
              /** What the visitor does to get from this step to the next (≤ 60 characters). */
              action: z
                .object({
                  kind: z.enum(['click', 'link', 'type', 'select', 'open']),
                  label: z.string().trim().min(1).max(60),
                })
                .optional(),
            }),
          )
          .min(2)
          .max(12),
      }),
    )
    .max(20),
  /** Names of flows found but not drawn because the Flows page is full; listed in the Read me. */
  flowsOmitted: z.array(z.string().max(60)).default([]),
  roles: z.record(z.string(), z.enum(ROLES)),
  notes: z.record(z.string(), z.string().max(200)).default({}),
  /** page ID → the name lmcap shows for that page (instead of the site's own title) */
  titles: z.record(z.string(), z.string().trim().min(1).max(60)).default({}),
});
export type Blueprint = z.infer<typeof BlueprintSchema>;

/**
 * Sites often give every page the same <title>. A non-home page whose name equals another page's name is
 * named from its URL instead ("/how-it-works" → "How It Works"), so screens and flows stay distinguishable.
 */
export function titleFor(
  store: Store,
  route: { runId: string; id: string; title: string | null; canonical: string },
) {
  const path = routePath(route.canonical);
  const title = route.title ?? '';
  if (path === '/') return title;
  const name = displayName(title, path);
  const clash = store
    .listRoutes(route.runId, 'keep')
    .some((o) => o.id !== route.id && displayName(o.title ?? '', routePath(o.canonical)) === name);
  return clash ? '' : title;
}

/** Kept routes as RouteInfo, plus the link graph with sampled-out routes folded into their template's kept page. */
export function routeInfos(store: Store, runId: string) {
  const all = store.listRoutes(runId);
  const kept = all.filter((r) => r.status === 'keep');
  const facts = store.listRouteFacts(runId);
  const perTemplate = new Map<string, number>();
  for (const r of all) perTemplate.set(r.template, (perTemplate.get(r.template) ?? 0) + 1);
  const infos: RouteInfo[] = kept.map((r) => ({
    id: r.id,
    canonical: r.canonical,
    path: routePath(r.canonical),
    template: r.template,
    title: titleFor(store, r),
    depth: r.depth,
    httpStatus: r.httpStatus,
    signals: facts.get(r.id)?.signals ?? null,
    templateCount: perTemplate.get(r.template) ?? 1,
    hidden: r.hidden,
  }));
  const start = kept.find((r) => r.source === 'start') ?? kept[0];
  if (!start) throw new AppError('LMC-BLU-001', 'the run has no kept routes');
  const keptByCanonical = new Map(kept.map((r) => [r.canonical, r.id]));
  const keptByTemplate = new Map<string, string>();
  for (const r of kept) if (!keptByTemplate.has(r.template)) keptByTemplate.set(r.template, r.id);
  const repOf = new Map<string, string>();
  for (const r of all) {
    if (r.status === 'keep') repOf.set(r.id, r.id);
    else {
      const rep =
        (r.duplicateOf && keptByCanonical.get(r.duplicateOf)) ||
        (r.skipReason === 'template-sample-limit' ? keptByTemplate.get(r.template) : undefined);
      if (rep) repOf.set(r.id, rep);
    }
  }
  // How each hidden screen is reached, with sampled-out pages folded into the kept page of their template.
  const viaOf = new Map(all.map((r) => [r.id, r.via] as const));
  for (const info of infos) {
    const via = viaOf.get(info.id);
    if (!via?.length) continue;
    const steps: NonNullable<RouteInfo['via']> = [];
    for (const v of via) {
      const route = repOf.get(v.route);
      if (!route || route === steps.at(-1)?.route) continue;
      steps.push({ route, ...(v.click ? { click: v.click } : {}) });
    }
    info.via = steps.filter((v) => v.route !== info.id);
  }
  const merged = new Map<string, Edge>();
  for (const e of store.listLinks(runId)) {
    const from = repOf.get(e.from);
    const to = repOf.get(e.to);
    if (!from || !to || from === to) continue;
    const key = `${from}|${to}|${e.region}`;
    const m = merged.get(key);
    if (m) {
      m.n += e.n;
      m.cta ||= e.cta;
      if (!m.trigger && e.trigger) m.trigger = e.trigger;
      if (!m.triggerKey && e.triggerKey) m.triggerKey = e.triggerKey;
      if (e.kind === 'click') m.kind = 'click';
    } else merged.set(key, { ...e, from, to });
  }
  const navOrder = [
    ...new Set(
      (facts.get(start.id)?.navOrder ?? []).map((id) => repOf.get(id)).filter((x): x is string => !!x),
    ),
  ];
  const authWalls = all.filter((r) => r.skipReason === 'auth-required').length;
  return { infos, startId: start.id, navOrder, authWalls, edges: [...merged.values()] };
}

export function buildBlueprint(store: Store, runId: string, config: RunConfig): Blueprint {
  const { infos, startId, navOrder, authWalls, edges } = routeInfos(store, runId);
  const parents = collectionParents(infos);
  const roles = new Map(infos.map((r) => [r.id, roleOf(r, parents)] as const));
  const kind = siteKind(infos, roles, authWalls);
  const areas = buildAreas(infos, roles, startId, navOrder, config.organize.maxAreas);
  const stateList = store.listStates(runId).map((st) => ({
    routeId: st.routeId,
    key: st.key,
    name: st.name,
    source: st.source,
    steps: st.steps as unknown as Array<Record<string, unknown>>,
  }));
  const areaIndex = new Map(areas.flatMap((a) => a.routes.map((r) => [r, a.id] as const)));
  const { flows, omitted } = config.organize.flows
    ? resolveFlowsDetailed({
        kind,
        routes: infos,
        roles,
        edges,
        startId,
        maxFlows: config.organize.maxFlows,
        maxSteps: config.organize.maxFlowSteps,
        navOrder,
        states: stateList,
        areaOf: (id) => areaIndex.get(id),
      })
    : { flows: [], omitted: [] as string[] };
  const jobs = store.listJobs(runId).filter((j) => j.status !== 'skipped').length;
  const layout =
    config.organize.layout === 'auto'
      ? jobs <= config.organize.singlePageMax
        ? 'single'
        : 'per-area'
      : config.organize.layout;
  return {
    version: 1,
    kind,
    layout,
    areas,
    flows: flows.map((f) => ({ id: f.id, name: f.name, steps: f.steps })),
    flowsOmitted: omitted.map((n) => n.slice(0, 60)),
    roles: Object.fromEntries(roles),
    notes: {},
    titles: {},
  };
}

export function validateBlueprint(input: unknown, store: Store, runId: string): Blueprint {
  const parsed = BlueprintSchema.safeParse(input);
  if (!parsed.success)
    throw new AppError(
      'LMC-BLU-001',
      parsed.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .slice(0, 5)
        .join('; '),
    );
  const bp = parsed.data;
  const kept = new Set(store.listRoutes(runId, 'keep').map((r) => r.id));
  const placed = bp.areas.flatMap((a) => a.routes);
  const missing = [...kept].filter((id) => !placed.includes(id));
  const unknown = placed.filter((id) => !kept.has(id));
  const dupes = placed.filter((id, i) => placed.indexOf(id) !== i);
  if (missing.length)
    throw new AppError(
      'LMC-BLU-001',
      `${missing.length} routes are not placed in an area: ${missing.slice(0, 3).join(', ')}`,
    );
  if (unknown.length) throw new AppError('LMC-BLU-001', `unknown routes: ${unknown.slice(0, 3).join(', ')}`);
  if (dupes.length) throw new AppError('LMC-BLU-001', `routes in two areas: ${dupes.slice(0, 3).join(', ')}`);
  if (new Set(bp.areas.map((a) => a.id)).size !== bp.areas.length)
    throw new AppError('LMC-BLU-001', 'area ids repeat');
  if (new Set(bp.flows.map((f) => f.id)).size !== bp.flows.length)
    throw new AppError('LMC-BLU-001', 'flow ids repeat');
  for (const f of bp.flows)
    for (const s of f.steps) {
      if (!kept.has(s.route)) throw new AppError('LMC-BLU-001', `flow ${f.id} uses an unknown route`);
      if (s.state && !store.getState(runId, s.route, s.state))
        throw new AppError('LMC-BLU-001', `flow ${f.id} uses an unknown state`);
    }
  for (const id of Object.keys(bp.notes))
    if (!kept.has(id)) throw new AppError('LMC-BLU-001', 'a note targets an unknown route');
  for (const id of Object.keys(bp.titles))
    if (!kept.has(id)) throw new AppError('LMC-BLU-001', 'a title targets an unknown route');
  return bp;
}

export function loadBlueprint(store: Store, runId: string, config: RunConfig): Blueprint {
  const stored = store.getBlueprint(runId);
  if (stored) return validateBlueprint(stored.bp, store, runId);
  const bp = buildBlueprint(store, runId, config);
  store.setBlueprint(runId, 'auto', bp);
  return bp;
}

/** Compact view for Claude: IDs, codes, titles and templates (≤ 60 chars), roles, counts. */
export function blueprintSummary(bp: Blueprint, store: Store, runId: string) {
  const codes = screenCodes(bp.areas);
  const route = (id: string) => {
    const r = store.getRoute(id);
    return {
      id,
      code: codes.get(id)!,
      title: displayName(r.title ?? '', routePath(r.canonical)).slice(0, 60),
      template: r.template.slice(0, 60),
      role: bp.roles[id] ?? 'content',
    };
  };
  return {
    kind: bp.kind,
    layout: bp.layout,
    areas: bp.areas.map((a) => ({ id: a.id, name: a.name, routes: a.routes.map(route) })),
    flows: bp.flows.map((f) => ({
      id: f.id,
      name: f.name,
      steps: f.steps.map((s) => `${codes.get(s.route)}${s.state ? `+${s.state}` : ''}`),
    })),
    notes: Object.keys(bp.notes).length,
    states: store.listStates(runId).map((s) => ({ route: s.routeId, key: s.key, name: s.name.slice(0, 60) })),
  };
}
