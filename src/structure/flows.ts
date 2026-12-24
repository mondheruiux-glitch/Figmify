import { displayName } from './areas.js';
import { adjacency, shortestPath } from './graph.js';
import { clean } from './spec.js';
import type { Edge, Flow, FlowAction, FlowStep, Role, RouteInfo, SiteKind } from './types.js';

/** A captured state of a page, as far as flows care: its name, where it came from and what opened it. */
export interface FlowState {
  routeId: string;
  key: string;
  name: string;
  source: 'auto' | 'manifest' | 'anonymous' | 'click-view';
  steps: Array<Record<string, unknown>>;
}

export interface Recipe {
  id: string;
  name: string;
  kinds: SiteKind[] | '*';
  /** A role, or roles joined by "|"; a "?" suffix makes the step optional. */
  steps: string[];
}

export const RECIPES: Recipe[] = [
  {
    id: 'browse-buy',
    name: 'Browse and buy',
    kinds: ['ecommerce'],
    steps: ['home', 'listing?', 'product', 'cart', 'checkout?'],
  },
  {
    id: 'evaluate',
    name: 'Evaluate and sign up',
    kinds: ['saas', 'marketing'],
    steps: ['home', 'pricing', 'auth'],
  },
  {
    id: 'read',
    name: 'Find and read',
    kinds: ['content', 'marketing', 'saas'],
    steps: ['home', 'listing', 'article'],
  },
  {
    id: 'learn',
    name: 'Learn from the docs',
    kinds: ['docs', 'saas'],
    steps: ['home', 'docs', 'docs?', 'search?'],
  },
  {
    id: 'work',
    name: 'Daily work',
    kinds: ['app'],
    steps: ['dashboard', 'listing?', 'settings?', 'account?'],
  },
  { id: 'search', name: 'Search', kinds: '*', steps: ['home', 'search', 'product|article|docs?'] },
  { id: 'sign-in', name: 'Sign in', kinds: '*', steps: ['home|dashboard', 'auth', 'auth?'] },
  { id: 'contact', name: 'Get in touch', kinds: '*', steps: ['home', 'contact', 'form?'] },
];

export interface ResolvedFlow extends Flow {
  /** Whether step i is reachable from step i-1 by a direct link (or one page in between). */
  linked: boolean[];
}

export interface FlowInput {
  kind: SiteKind;
  routes: RouteInfo[];
  roles: Map<string, Role>;
  edges: Edge[];
  startId: string;
  maxFlows: number;
  maxSteps: number;
  /** Home's header navigation, in order. Used for visit flows when no recipe fits. */
  navOrder?: string[];
  /** Captured states: form steps and sign-in dialogs become flows. */
  states?: FlowState[];
  /** The area of a page, to spread hidden-screen journeys over the site. */
  areaOf?: (routeId: string) => string | undefined;
}

export function resolveFlows(input: FlowInput): ResolvedFlow[] {
  return resolveFlowsDetailed(input).flows;
}

/** What a visitor presses to get from `a` to `b`: the recorded control text, when there is one. */
function edgeAction(adj: ReturnType<typeof adjacency>, a: string, b: string): FlowAction | undefined {
  const rank = (e: Edge) => (e.kind === 'click' ? 3 : 0) + (e.cta ? 2 : 0) + (e.region === 'nav' ? 1 : 0);
  const e = (adj.get(a) ?? [])
    .filter((x) => x.to === b && x.trigger && clean(x.trigger, 60))
    .sort((x, y) => rank(y) - rank(x))[0];
  return e ? { kind: e.kind === 'click' ? 'click' : 'link', label: clean(e.trigger!, 60) } : undefined;
}

const seqKey = (steps: FlowStep[]) => steps.map((s) => `${s.route}#${s.state}`).join('>');
const shortName = (name: string) => (name.length > 40 ? `${name.slice(0, 39).trimEnd()}…` : name);
/** "View: Pricing" → "Pricing"; "Sign in › Forgot password" → "Forgot password". */
const openerLabel = (stateName: string) =>
  clean(
    stateName
      .split(' › ')
      .at(-1)!
      .replace(/^[A-Za-z ]{2,16}:\s+/, ''),
    60,
  );
const hasKey = (steps: Array<Record<string, unknown>>, key: string) => steps.some((x) => key in x);

/** One flow per multi-step form: the page, then each form screen in order, with the button pressed between them. */
function wizardFlows(input: FlowInput): ResolvedFlow[] {
  const byRoute = new Map<string, FlowState[]>();
  for (const st of input.states ?? [])
    if (st.source === 'auto' && hasKey(st.steps, 'advance')) {
      const list = byRoute.get(st.routeId) ?? [];
      list.push(st);
      byRoute.set(st.routeId, list);
    }
  const out: ResolvedFlow[] = [];
  for (const [routeId, list] of byRoute) {
    const route = input.routes.find((r) => r.id === routeId);
    if (!route) continue;
    // Branches of the first question repeat step numbers: the first screen found for each number is kept.
    const num = (st: FlowState) => Number(/^Step (\d+)/.exec(st.name)?.[1] ?? st.steps.length);
    const chain = new Map<number, FlowState>();
    for (const st of [...list].sort((a, b) => num(a) - num(b)))
      if (!chain.has(num(st))) chain.set(num(st), st);
    const states = [...chain.values()];
    const pressed = (st: FlowState) => {
      const adv = st.steps.filter((x) => 'advance' in x).at(-1);
      const label = typeof adv?.as === 'string' ? clean(adv.as, 60) : '';
      return label ? ({ kind: 'click', label } as FlowAction) : undefined;
    };
    const steps: FlowStep[] = [
      { route: routeId, state: '', ...(pressed(states[0]!) ? { action: pressed(states[0]!)! } : {}) },
      ...states.map((st, i): FlowStep => {
        const next = states[i + 1];
        const action = next ? pressed(next) : undefined;
        return { route: routeId, state: st.key, ...(action ? { action } : {}) };
      }),
    ].slice(0, input.maxSteps);
    if (steps.length < 2) continue;
    out.push({
      id: '',
      name: shortName(`${displayName(route.title, route.path)} form (${steps.length} steps)`),
      steps,
      linked: steps.map(() => true),
    });
  }
  return out;
}

/** Sign in, sign up and the views inside them: the page, the dialog, then what it leads to. */
function signInFlows(input: FlowInput): ResolvedFlow[] {
  const auth = (input.states ?? []).filter((s) => s.source === 'anonymous');
  const out: ResolvedFlow[] = [];
  for (const top of auth.filter((s) => !s.name.includes(' › '))) {
    const kids = auth.filter((s) => s.routeId === top.routeId && s.name.startsWith(`${top.name} › `));
    const start: FlowStep = {
      route: top.routeId,
      state: '',
      action: { kind: 'click', label: openerLabel(top.name) },
    };
    const make = (kid?: FlowState): ResolvedFlow => {
      const steps: FlowStep[] = [
        start,
        {
          route: top.routeId,
          state: top.key,
          ...(kid ? { action: { kind: 'click' as const, label: openerLabel(kid.name) } } : {}),
        },
        ...(kid ? [{ route: top.routeId, state: kid.key }] : []),
      ];
      return {
        id: '',
        name: shortName(kid ? `${clean(top.name, 20)} › ${openerLabel(kid.name)}` : clean(top.name, 40)),
        steps,
        linked: steps.map(() => true),
      };
    };
    if (!kids.length) out.push(make());
    for (const kid of kids) out.push(make(kid));
  }
  return out;
}

/**
 * Screens that no link leads to, each with the shortest known path from the start page.
 * Spread over areas (or over the page that opens them) so one busy menu does not use every slot.
 */
function hiddenFlows(input: FlowInput, adj: ReturnType<typeof adjacency>): ResolvedFlow[] {
  const known = new Set(input.routes.map((r) => r.id));
  const journeys: Array<{ route: RouteInfo; steps: FlowStep[]; key: string }> = [];
  for (const r of input.routes) {
    if (!r.hidden || !r.via?.length) continue;
    const path = r.via.filter((v) => known.has(v.route));
    if (!path.length || path.length !== r.via.length) continue;
    const steps: FlowStep[] = path.map((v, i): FlowStep => {
      const next = path[i + 1]?.route ?? r.id;
      const action: FlowAction | undefined = v.click
        ? { kind: 'click', label: clean(v.click.label, 60) }
        : edgeAction(adj, v.route, next);
      return { route: v.route, state: '', ...(action ? { action } : {}) };
    });
    steps.push({ route: r.id, state: '' });
    if (steps.length > input.maxSteps) continue;
    journeys.push({ route: r, steps, key: input.areaOf?.(r.id) ?? path.at(-1)!.route });
  }
  // A journey that is the start of a longer one adds nothing.
  const sigs = journeys.map((j) => seqKey(j.steps));
  const kept = journeys.filter((_, i) => !sigs.some((o, k) => k !== i && o.startsWith(`${sigs[i]}>`)));
  kept.sort((a, b) => a.steps.length - b.steps.length || a.route.path.localeCompare(b.route.path));
  // Round-robin over the groups.
  const groups = new Map<string, typeof kept>();
  for (const j of kept) groups.set(j.key, [...(groups.get(j.key) ?? []), j]);
  const ordered: typeof kept = [];
  for (let i = 0; ordered.length < kept.length; i++)
    for (const g of groups.values()) if (g[i]) ordered.push(g[i]!);
  return ordered.map((j) => ({
    id: '',
    name: shortName(`Hidden: ${displayName(j.route.title, j.route.path)}`),
    steps: j.steps,
    linked: j.steps.map(() => true),
  }));
}

export interface FlowResult {
  flows: ResolvedFlow[];
  /** Names of flows found but left out because the page holds `maxFlows`. */
  omitted: string[];
}

export function resolveFlowsDetailed(input: FlowInput): FlowResult {
  const adj = adjacency(input.edges);
  const inbound = new Map<string, number>();
  for (const e of input.edges) inbound.set(e.to, (inbound.get(e.to) ?? 0) + e.n);
  const candidatesFor = (roles: Role[], exclude: Set<string>) =>
    input.routes
      .filter((r) => roles.includes(input.roles.get(r.id)!) && !exclude.has(r.id))
      .sort(
        (a, b) =>
          a.depth - b.depth ||
          (inbound.get(b.id) ?? 0) - (inbound.get(a.id) ?? 0) ||
          a.path.localeCompare(b.path),
      );

  const out: ResolvedFlow[] = [];
  const seen = new Set<string>();
  for (const recipe of RECIPES) {
    if (out.length >= input.maxFlows) break;
    if (recipe.kinds !== '*' && !recipe.kinds.includes(input.kind)) continue;
    const chosen: string[] = [];
    const linked: boolean[] = [];
    let ok = true;
    for (const raw of recipe.steps) {
      const optional = raw.endsWith('?');
      const roles = raw.replace(/\?$/, '').split('|') as Role[];
      const cands = candidatesFor(roles, new Set(chosen));
      if (!cands.length) {
        if (optional) continue;
        ok = false;
        break;
      }
      if (!chosen.length) {
        chosen.push((cands.find((c) => c.id === input.startId) ?? cands[0]!).id);
        linked.push(true);
        continue;
      }
      const last = chosen.at(-1)!;
      let best: { id: string; path: string[] | null } = { id: cands[0]!.id, path: null };
      for (const c of cands) {
        const path = shortestPath(adj, last, c.id, 2);
        if (path && (!best.path || path.length < best.path.length)) best = { id: c.id, path };
      }
      // An optional step with no link from the previous one would invent a journey: skip it.
      if (optional && !best.path) continue;
      if (best.path?.length === 3 && !chosen.includes(best.path[1]!)) {
        chosen.push(best.path[1]!); // the one page a visitor really passes through
        linked.push(true);
      }
      chosen.push(best.id);
      linked.push(!!best.path);
    }
    if (!ok || chosen.length < 2) continue;
    const steps = chosen.slice(0, input.maxSteps);
    const sig = steps.join('>');
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({
      id: `f${out.length + 1}`,
      name: recipe.name,
      steps: steps.map((route) => ({ route, state: '' })),
      linked: linked.slice(0, steps.length),
    });
  }
  const recipes = out.map((f) => f);
  const others = [wizardFlows(input), signInFlows(input), hiddenFlows(input, adj)];
  // Every source gets its first flow before any source gets a second one; cut-offs go to the Read me.
  const pool = [recipes, ...others];
  const picked = new Set<ResolvedFlow>();
  const have = new Set<string>();
  const take = (f: ResolvedFlow) => {
    const sig = seqKey(f.steps);
    if (have.has(sig) || picked.size >= input.maxFlows) return false;
    have.add(sig);
    picked.add(f);
    return true;
  };
  for (const list of pool) for (const f of list) if (take(f)) break;
  for (const list of pool) for (const f of list) take(f);
  const omitted = pool.flat().filter((f) => !picked.has(f) && !have.has(seqKey(f.steps)));
  const flows = pool.flat().filter((f) => picked.has(f));
  const seenPages = new Set(flows.map((f) => [...f.steps.map((x) => x.route)].sort().join('>')));
  addVisitFlows(input, adj, flows, seenPages);
  for (const f of flows) {
    f.steps.forEach((st, i) => {
      const next = f.steps[i + 1];
      if (!next || st.action || st.state || next.route === st.route) return;
      const action = edgeAction(adj, st.route, next.route);
      if (action) st.action = action;
    });
  }
  flows.forEach((f, i) => (f.id = `f${i + 1}`));
  return { flows, omitted: omitted.map((f) => f.name) };
}

/**
 * Small sites match no recipe. Give them one short flow per main page instead of an empty Flows page:
 * Home → page, plus the page it most often leads to. Only links that really exist are used.
 */
function addVisitFlows(
  input: Parameters<typeof resolveFlows>[0],
  adj: ReturnType<typeof adjacency>,
  out: ResolvedFlow[],
  seen: Set<string>,
) {
  if (out.length >= 3) return; // a recipe-rich site does not need the fallback
  const nav = input.navOrder ?? [];
  const fromHome = [...(adj.get(input.startId) ?? [])]
    .filter((e) => e.to !== input.startId)
    .sort((a, b) => b.n - a.n)
    .map((e) => e.to);
  const targets = [...new Set(nav.length ? nav : out.length ? [] : fromHome)].filter(
    (id) => id !== input.startId && input.routes.some((r) => r.id === id),
  );
  const room = Math.min(4, input.maxFlows - out.length);
  let added = 0;
  for (const target of targets) {
    if (out.length >= input.maxFlows || added >= room) break;
    const chosen = [input.startId, target];
    const linked = [true, (adj.get(input.startId) ?? []).some((e) => e.to === target)];
    const next = [...(adj.get(target) ?? [])]
      .filter((e) => !chosen.includes(e.to) && input.routes.some((r) => r.id === e.to))
      .sort((a, b) => b.n - a.n)[0];
    if (next && input.maxSteps >= 3) {
      chosen.push(next.to);
      linked.push(true);
    }
    // The same pages in another order is the same journey for a map reader.
    const sig = [...chosen].sort().join('>');
    if (seen.has(sig)) continue;
    seen.add(sig);
    const nameOf = (id: string) => {
      const r = input.routes.find((x) => x.id === id)!;
      return displayName(r.title, r.path);
    };
    const name =
      chosen.length > 2 ? `${nameOf(chosen[1]!)} → ${nameOf(chosen[2]!)}` : `Visit ${nameOf(target)}`;
    out.push({
      id: `f${out.length + 1}`,
      // The blueprint allows 40 characters; two page names can be longer.
      name: name.length > 40 ? `${name.slice(0, 39).trimEnd()}…` : name,
      steps: chosen.map((route) => ({ route, state: '' })),
      linked,
    });
    added++;
  }
}
