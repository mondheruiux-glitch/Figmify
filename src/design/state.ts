import type { RunConfig } from '../config/schema.js';
import { AppError } from '../errors.js';
import type { Store } from '../store/db.js';
import { needsOf } from './kit-tokens.js';
import { measuredKit } from './kit-state.js';
import type { StateColor } from './palette.js';
import { keepNames } from './typography.js';
import { deriveTokens } from './tokens.js';
import {
  mergeProfiles,
  ProfileSchema,
  TokenSetSchema,
  type CssVar,
  type Profile,
  type TokenSet,
} from './types.js';

/** Latest profile per area, as recorded by the `profile:*` steps. */
export function latestProfiles(store: Store, runId: string): Map<string, Profile> {
  const out = new Map<string, Profile>();
  for (const e of store.listEvents(runId, 'design.profile')) {
    const parsed = ProfileSchema.safeParse(e.data?.profile);
    if (parsed.success) out.set(String(e.data?.areaKey), parsed.data);
  }
  return out;
}

/** The site's own `:root` custom properties; a name with different values on different screens is dropped. */
export function cssVarsOf(store: Store, runId: string): CssVar[] {
  const seen = new Map<string, Set<string>>();
  for (const j of store.listJobs(runId)) {
    if (j.status !== 'completed') continue;
    for (const v of store.getScreenFacts(j.id)?.cssVars ?? []) {
      const set = seen.get(v.name) ?? new Set<string>();
      set.add(v.value);
      seen.set(v.name, set);
    }
  }
  return [...seen.entries()]
    .filter(([, values]) => values.size === 1)
    .map(([name, values]) => ({ name, value: [...values][0]! }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

const HEX = /^#[0-9a-f]{6}$/;
/** The colours the site's CSS gives buttons, links and fields in their states, most common first. */
export function stateColorsOf(store: Store, runId: string): StateColor[] {
  const seen = new Map<string, StateColor & { n: number }>();
  const add = (c: Omit<StateColor, 'hex'>, value: unknown) => {
    const hex = typeof value === 'string' ? value.split(' ')[0]!.toLowerCase() : '';
    if (!HEX.test(hex)) return;
    const key = [c.base, c.state, c.use, hex].join('|');
    const e = seen.get(key) ?? { ...c, hex, n: 0 };
    e.n++;
    seen.set(key, e);
  };
  for (const j of store.listJobs(runId)) {
    const ui = j.status === 'completed' ? store.getScreenFacts(j.id)?.ui : null;
    if (!ui) continue;
    for (const [group, states] of Object.entries(ui.states ?? {})) {
      const bg = ui.els.find((e) => e.group === group)?.style.bg?.toLowerCase();
      const base = bg && HEX.test(bg) ? bg : null;
      for (const state of ['hover', 'focus', 'pressed'] as const) {
        const d = states[state];
        if (!d) continue;
        add({ base, state, use: 'fill' }, d.bg);
        add({ base, state, use: 'text' }, d.fg);
        add({ base, state, use: 'stroke' }, d.border);
        add({ base, state, use: 'outline' }, d.outline);
      }
    }
  }
  return [...seen.values()].sort((a, b) => b.n - a.n || (a.hex < b.hex ? -1 : 1)).map(({ n: _n, ...c }) => c);
}

export function saveTokens(store: Store, runId: string, set: TokenSet, source: 'auto' | 'edited') {
  store.event(runId, 'design.tokenset', { source, set });
}

/**
 * The token set for the run: the edited one if there is one; otherwise derived from the latest profiles
 * (again when a profile step ran after it was derived).
 */
export function currentTokens(
  store: Store,
  runId: string,
  config: RunConfig,
  reset = false,
): { set: TokenSet; source: 'auto' | 'edited' } {
  const last = store.listEvents(runId, 'design.tokenset').at(-1);
  const stored = last ? TokenSetSchema.safeParse(last.data?.set) : null;
  const newestProfile = store.listEvents(runId, 'design.profile').at(-1);
  if (!reset && last && stored?.success) {
    const source = last.data?.source === 'edited' ? 'edited' : 'auto';
    if (source === 'edited' || !newestProfile || newestProfile.at <= last.at)
      return { set: stored.data, source };
  }
  const profiles = [...latestProfiles(store, runId).values()];
  if (!profiles.length) throw new AppError('LMC-ORG-001', 'run the profile steps first');
  const fresh = deriveTokens(
    mergeProfiles(profiles),
    cssVarsOf(store, runId),
    config.design,
    stateColorsOf(store, runId),
    config.design.kit ? needsOf(measuredKit(store, runId, config)) : undefined,
  );
  const set = stored?.success ? { ...fresh, text: keepNames(fresh.text, stored.data.text) } : fresh;
  saveTokens(store, runId, set, 'auto');
  return { set, source: 'auto' };
}

export interface TokensResult {
  /** The primitives. */
  collectionId: string;
  /** The roles that point at them. Absent in files made before 0.4.0. */
  semanticId?: string;
  variables: Record<string, string>;
  textStyles: Record<string, string>;
  effectStyles: Record<string, string>;
}
export function lastTokensResult(store: Store, runId: string): TokensResult | null {
  const e = store.listEvents(runId, 'design.tokens').at(-1);
  return e?.data ? (e.data as unknown as TokensResult) : null;
}
