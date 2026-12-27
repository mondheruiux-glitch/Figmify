import type { BrowserPool } from '../browser/pool.js';
import type { RunConfig } from '../config/schema.js';
import type { Viewport } from '../config/viewports.js';
import { AppError } from '../errors.js';
import { log } from '../log.js';
import type { RouteRow } from '../store/db.js';
import type { Scope } from '../url/scope.js';
import { createLimiter, shortHash } from '../util.js';
import { exploreAuth, exploreStates, exploreWizard, type SharedState } from './explorer.js';
import type { Step } from './manifest.js';

export interface FoundState {
  viewportId: string;
  name: string;
  steps: Step[];
  /** 'anonymous': a sign-in view, captured without the saved session. */
  source: 'auto' | 'anonymous';
  shared?: SharedState;
}

/** One state of a page, with every size it was found at. */
export interface MergedState {
  key: string;
  name: string;
  steps: Step[];
  source: FoundState['source'];
  viewports: string[];
  /** Per size: what a header, nav or footer control opened can differ between desktop and mobile. */
  shared: Record<string, SharedState> | null;
}

/** The same control with the same steps on two sizes is one state, captured at both. */
export function mergeSizes(states: FoundState[]): MergedState[] {
  const byKey = new Map<string, MergedState>();
  for (const s of states) {
    const key = `s_${shortHash(s.name + JSON.stringify(s.steps) + '[]', 8)}`;
    let merged = byKey.get(key);
    if (!merged) {
      merged = { key, name: s.name, steps: s.steps, source: s.source, viewports: [], shared: null };
      byKey.set(key, merged);
    }
    if (!merged.viewports.includes(s.viewportId)) merged.viewports.push(s.viewportId);
    if (s.shared) (merged.shared ??= {})[s.viewportId] = s.shared;
  }
  return [...byKey.values()];
}

export interface RouteFindings {
  states: FoundState[];
  /** What the step walker could not get past. */
  notes: string[];
  /** Error codes of the sizes at which the page could not be explored. */
  failed: string[];
}

/** Pages explored side by side. */
const PAGES_AT_ONCE = 3;

/**
 * Finds the states, form steps and sign-in views of every page. The answer is in the order of `routes` and does not
 * depend on which page finished first.
 */
export async function exploreRoutes(
  pool: BrowserPool,
  routes: RouteRow[],
  vps: Viewport[],
  config: RunConfig,
  scope: Scope,
  o: { workers?: number; onPage?: (route: RouteRow, viewportId: string) => void } = {},
): Promise<RouteFindings[]> {
  // Sign-in is the same from every page: the first page in order that offers it, per size, keeps it.
  const signInAt = new Map<string, number>();
  const one = async (route: RouteRow, index: number): Promise<RouteFindings> => {
    const out: RouteFindings = { states: [], notes: [], failed: [] };
    for (const vp of vps) {
      o.onPage?.(route, vp.id);
      const t0 = Date.now();
      const before = out.states.length;
      try {
        for (const st of await exploreStates(pool, route, vp, config, scope))
          out.states.push({ viewportId: vp.id, source: 'auto', ...st });
        const wizard = await exploreWizard(pool, route, vp, config, scope);
        for (const st of wizard.screens) out.states.push({ viewportId: vp.id, source: 'auto', ...st });
        out.notes.push(...wizard.notes);
        // No need to look once an earlier page has it.
        if ((signInAt.get(vp.id) ?? Infinity) > index) {
          const auth = await exploreAuth(pool, route, vp, config, scope);
          if (auth.length) signInAt.set(vp.id, Math.min(index, signInAt.get(vp.id) ?? Infinity));
          for (const st of auth) out.states.push({ viewportId: vp.id, source: 'anonymous', ...st });
        }
      } catch (e) {
        // One page that will not load must not end the whole scan.
        if (!(e instanceof AppError)) throw e;
        out.failed.push(e.code);
      }
      log('info', 'explore.page', {
        route: route.id,
        vp: vp.id,
        ms: Date.now() - t0,
        states: out.states.length - before,
      });
    }
    return out;
  };
  const limit = createLimiter(o.workers ?? PAGES_AT_ONCE);
  const settled = await Promise.allSettled(routes.map((r, i) => limit(() => one(r, i))));
  const found = settled.map((s) => {
    if (s.status === 'rejected') throw s.reason;
    return s.value;
  });
  // A later page may have looked before an earlier one was done: its sign-in views are dropped.
  return found.map((f, i) => ({
    ...f,
    states: f.states.filter((s) => s.source !== 'anonymous' || signInAt.get(s.viewportId) === i),
  }));
}
