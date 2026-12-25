import type { RunConfig } from '../../config/schema.js';
import { CATALOG } from '../../design/catalog.js';
import { gridOf } from '../../design/kit-grid.js';
import { currentKit, paletteOfRun } from '../../design/kit-state.js';
import { nearestColor } from '../../design/colors.js';
import { styleFor } from '../../design/kit-tokens.js';
import { LEVELS, type KitSet, type Part } from '../../design/kit-types.js';
import { pack } from '../../design/pack.js';
import { currentTokens, lastTokensResult } from '../../design/state.js';
import type { TokenSet } from '../../design/types.js';
import { AppError } from '../../errors.js';
import type { Store } from '../../store/db.js';
import { screenCodes } from '../../structure/areas.js';
import type { Blueprint } from '../../structure/blueprint.js';
import { shortHash } from '../../util.js';
import { frameIds, hexOf, need, shadowKey } from '../design-data.js';
import { pageKeyOf, routeTitle } from './shared.js';

/** Bumped when `figma/kit` draws a component differently, so files get the new drawing. */
const DRAWING = 1;

const A11Y_WORDS: Record<KitSet['a11y'][number]['rule'], string> = {
  'text-contrast': 'text contrast is',
  'non-text-contrast': 'the edge has',
  'focus-visible': 'focus shows',
  'target-size': 'the target is',
  'color-only': 'the difference is',
  'no-name': 'for screen readers it has',
};

/** Token variables by hex, and by `use|hex` for the roles, so the kit links to the same variables as the screens. */
function colorVars(set: TokenSet, variables: Record<string, string>): Record<string, string> {
  return Object.fromEntries([
    ...set.colors.flatMap((c) => (variables[c.name] ? [[c.hex, variables[c.name]!]] : [])),
    ...set.semantic.flatMap((s) =>
      variables[s.name] ? [[`${s.use}|${hexOf(set, s.ref)}`, variables[s.name]!]] : [],
    ),
  ]);
}

/** Every component set as `figma/kit` builds it: measured values already moved to the tokens of this file. */
export function kitData(store: Store, runId: string, config: RunConfig, bp: Blueprint) {
  const { kit, missing, total } = currentKit(store, runId, config);
  if (total > 0 && missing === total)
    throw new AppError(
      'LMC-ORG-001',
      'These screens were captured before components were measured. Recapture them (lmcap recapture) with design.kit on.',
    );
  const res = config.design.tokens ? lastTokensResult(store, runId) : null;
  const set = res ? currentTokens(store, runId, config).set : null;
  const ids = (list: TokenSet['space'] = []) =>
    Object.fromEntries(
      list.flatMap((t) => (res?.variables[t.name] ? [[t.v, res.variables[t.name]!]] : [])),
    ) as Record<string, string>;
  const effects = new Map(
    (set?.shadows ?? []).flatMap((s) => {
      const id = res?.effectStyles[s.name];
      return id ? [[shadowKey(s), id] as const] : [];
    }),
  );
  const resolve = (p: Part): unknown => {
    if (p.p === 'frame') {
      const { shadow, ...rest } = p;
      const fx = shadow && effects.get(shadow.map((l) => l.join(',')).join(';'));
      return { ...rest, ...(fx ? { fx } : shadow ? { shadow } : {}), kids: p.kids.map(resolve) };
    }
    if (p.p !== 'text' || !set) return p;
    const name = styleFor(p.f, set.text);
    const style = name && res?.textStyles[name];
    return style ? { ...p, style } : p;
  };

  // Where a component was seen: the first screens that show it, by their code and title.
  const codes = screenCodes(bp.areas);
  const jobs = new Map(store.listJobs(runId).flatMap((j) => (j.nodeId ? [[j.nodeId, j] as const] : [])));
  const usedIn = (s: KitSet) => {
    const out = new Map<string, { id: string; name: string }>();
    for (const u of s.variants.flatMap((v) => v.uses ?? [])) {
      const j = jobs.get(u.frameId);
      if (j && !out.has(j.routeId) && out.size < 5)
        out.set(j.routeId, {
          id: u.frameId,
          name: `${codes.get(j.routeId) ?? ''} ${routeTitle(store, j.routeId)}`.trim().slice(0, 60),
        });
    }
    return [...out.values()];
  };
  const tokenOf = new Map<string, string>();
  for (const c of set?.colors ?? []) tokenOf.set(c.hex, c.name);
  for (const c of set?.semantic ?? []) tokenOf.set(hexOf(set!, c.ref), c.name);
  /** One sentence for each problem, with the variants that have it. */
  const findings = (s: KitSet) => {
    const same = new Map<string, string[]>();
    for (const f of s.a11y) {
      const fix = f.suggest ? ` Use ${tokenOf.get(f.suggest) ?? f.suggest}.` : '';
      const text = `${A11Y_WORDS[f.rule]} ${f.found}, needs ${f.need}.${fix}`;
      same.set(text, [...new Set([...(same.get(text) ?? []), f.variant])]);
    }
    return [...same].map(([text, [first, ...more]]) => {
      const all = more.length + 1 >= s.variants.length;
      const who = all ? 'All variants' : more.length ? `${first} and ${more.length} more` : first;
      return `${who}: ${text}`;
    });
  };

  const packed = pack(
    kit.sets.map((s) => ({
      key: s.key,
      level: s.level,
      name: s.name,
      uses: s.uses,
      screens: s.screens,
      doc: s.doc,
      a11y: findings(s),
      usedIn: usedIn(s),
      grid: gridOf(s),
      variants: s.variants.map((v) => {
        const part = resolve(v.part);
        return { key: v.key, part, hash: shortHash(JSON.stringify([DRAWING, part]), 10) };
      }),
    })),
  );
  const family = (name: string) => name.split(' / ')[0]!;
  const have = new Set(kit.sets.map((s) => family(s.name)));
  return {
    mode: 'kit' as const,
    runId,
    pageId: need(store, runId, 'page:components'),
    palette: kit.palette ?? paletteOfRun(store, runId) ?? { light: '#ffffff', dark: '#000000' },
    colors: set && res ? colorVars(set, res.variables) : {},
    space: ids(set?.space),
    radius: ids(set?.radius),
    /** Stands in for a picture that is not in the file any more. */
    empty: nearestColor('#d9dce1', set?.colors.map((c) => c.hex) ?? []),
    absent: Object.fromEntries(
      LEVELS.map((level) => [
        level,
        [...new Set(CATALOG.filter((e) => e.level === level).map((e) => family(e.name)))].filter(
          (n) => !have.has(n),
        ),
      ]),
    ),
    sets: packed.value,
    table: packed.table,
  };
}

const tenth = (v: number) => Math.round(v * 10) / 10;
/** Every place on the screens of an area where a variant was seen. The numbers in `uses` point into the lists. */
export function swapData(store: Store, runId: string, config: RunConfig, bp: Blueprint, areaId: string) {
  const frames = frameIds(store, runId, bp, areaId);
  const at = new Map(frames.map((id, n) => [id, n]));
  const variants: string[] = [];
  const uses: number[][] = [];
  for (const set of currentKit(store, runId, config).kit.sets)
    for (const v of set.variants) {
      const mine = (v.uses ?? []).filter((u) => at.has(u.frameId));
      if (!mine.length) continue;
      const n = variants.push(`${set.key}|${v.key}`) - 1;
      for (const { frameId, box: b } of mine)
        uses.push([n, at.get(frameId)!, tenth(b.x), tenth(b.y), tenth(b.w), tenth(b.h)]);
    }
  return {
    mode: 'swap' as const,
    runId,
    pageId: need(store, runId, `page:${pageKeyOf(bp, areaId)}`),
    componentsPageId: need(store, runId, 'page:components'),
    frames,
    variants,
    uses: uses.slice(0, 3000),
  };
}
