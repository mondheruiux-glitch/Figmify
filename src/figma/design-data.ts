import { AppError } from '../errors.js';
import type { RunConfig } from '../config/schema.js';
import { codeNames } from '../design/export.js';
import { readFileSync } from 'node:fs';
import { currentKit, iconList, paletteOfRun } from '../design/kit-state.js';
import { CATALOG, SECTIONS } from '../design/catalog.js';
import { gridData, gridOf } from '../design/kit-grid.js';
import { LEVELS, levelOf } from '../design/kit-levels.js';
import { CATEGORIES } from '../design/kit-types.js';
import { currentTokens, lastTokensResult } from '../design/state.js';
import type { Store } from '../store/db.js';
import { pageKeyOf } from './organize-data.js';
import type { Blueprint } from '../structure/blueprint.js';

/** Node IDs of every completed frame (all sizes and states) of one area, or of the whole run. */
export function frameIds(store: Store, runId: string, bp: Blueprint, areaId?: string): string[] {
  const routes = new Set(bp.areas.filter((a) => !areaId || a.id === areaId).flatMap((a) => a.routes));
  return store
    .listJobs(runId)
    .filter((j) => j.status === 'completed' && j.nodeId && routes.has(j.routeId))
    .map((j) => j.nodeId as string);
}

const need = (store: Store, runId: string, key: string) => {
  const id = store.getFigmaNode(runId, key);
  if (!id) throw new Error(`${key} is not bound; run the structure step first`);
  return id;
};

export function profileData(store: Store, runId: string, bp: Blueprint, areaId: string) {
  if (!bp.areas.some((a) => a.id === areaId)) throw new Error(`unknown area ${areaId}`);
  return {
    mode: 'profile' as const,
    runId,
    areaKey: `area:${areaId}`,
    frameIds: frameIds(store, runId, bp, areaId),
  };
}

export function tokensData(store: Store, runId: string, config: RunConfig) {
  const { set } = currentTokens(store, runId, config);
  const prev = lastTokensResult(store, runId);
  return {
    mode: 'tokens' as const,
    runId,
    host: new URL(store.getRun(runId).startUrl).host,
    pageId: need(store, runId, 'page:tokens'),
    collectionId: prev?.collectionId ?? null,
    previous: prev
      ? { variables: prev.variables, textStyles: prev.textStyles, effectStyles: prev.effectStyles }
      : null,
    tokens: set,
    code: codeNames(set),
  };
}

const shadowKey = (s: { x: number; y: number; blur: number; spread: number; hex: string; alpha: number }) =>
  [s.x, s.y, s.blur, s.spread, s.hex, s.alpha].join(',');

/** Section 01 of the Components page: samples of the variables and styles the tokens step made, and the icons. */
export function foundationsData(store: Store, runId: string, config: RunConfig) {
  const res = config.design.tokens ? lastTokensResult(store, runId) : null;
  const { set } = res ? currentTokens(store, runId, config) : { set: null };
  const idOf = (ids: Record<string, string>, name: string) => ids[name] ?? null;
  return {
    mode: 'foundations' as const,
    runId,
    pageId: need(store, runId, 'page:components'),
    maxIcons: 40,
    tokens:
      res && set
        ? {
            colors: set.colors.slice(0, 24).map((c) => ({
              name: c.name,
              hex: c.hex,
              id: idOf(res.variables, c.name),
            })),
            text: set.text.slice(0, 12).map((t) => ({
              name: t.name,
              family: t.family,
              style: t.style,
              id: idOf(res.textStyles, t.name),
            })),
            space: set.space
              .slice(0, 10)
              .map((t) => ({ name: t.name, v: t.v, id: idOf(res.variables, t.name) })),
            radius: set.radius
              .slice(0, 8)
              .map((t) => ({ name: t.name, v: t.v, id: idOf(res.variables, t.name) })),
            shadows: set.shadows.slice(0, 6).map((t) => ({
              name: t.name,
              blur: t.blur,
              id: idOf(res.effectStyles, t.name),
            })),
          }
        : null,
  };
}

export function bindData(store: Store, runId: string, config: RunConfig, bp: Blueprint, areaId: string) {
  const { set } = currentTokens(store, runId, config);
  const res = lastTokensResult(store, runId);
  if (!res) throw new Error('run the tokens step first');
  const pick = <T extends { name: string }, U>(
    list: T[],
    ids: Record<string, string>,
    f: (t: T, id: string) => U,
  ) => list.flatMap((t) => (ids[t.name] ? [f(t, ids[t.name]!)] : []));
  return {
    mode: 'bind' as const,
    runId,
    areaKey: `area:${areaId}`,
    frameIds: frameIds(store, runId, bp, areaId),
    colors: pick(set.colors, res.variables, (t, id) => ({ hex: t.hex, id })),
    space: pick(set.space, res.variables, (t, id) => ({ v: t.v, id })),
    radius: pick(set.radius, res.variables, (t, id) => ({ v: t.v, id })),
    text: pick(set.text, res.textStyles, (t, id) => ({
      family: t.family,
      style: t.style,
      size: t.size,
      lh: t.lh,
      ls: t.ls,
      id,
    })),
    shadows: pick(set.shadows, res.effectStyles, (t, id) => ({ key: shadowKey(t), id })),
  };
}

export function componentsData(store: Store, runId: string, config: RunConfig, bp: Blueprint) {
  return {
    mode: 'components' as const,
    runId,
    host: new URL(store.getRun(runId).startUrl).host,
    pageId: need(store, runId, 'page:components'),
    frameIds: frameIds(store, runId, bp),
    minRepeats: config.design.minRepeats,
    // With the kit on, patterns are only what the kit does not cover: keep that list short.
    maxComponents: Math.min(config.design.maxComponents, config.design.kit ? 16 : 80),
  };
}

/** Layers the kit was built from, for the swap: each use of a variant that has no state change of its own. */
function kitUses(store: Store, runId: string, config: RunConfig, frames: string[]) {
  const here = new Set(frames);
  const out: Array<{ set: string; variant: string; frameId: string; box: unknown; label: string }> = [];
  for (const set of currentKit(store, runId, config).kit.sets)
    for (const v of set.variants)
      for (const u of v.uses ?? [])
        if (here.has(u.frameId) && out.length < 400)
          out.push({ set: set.key, variant: v.key, frameId: u.frameId, box: u.box, label: u.label });
  return out;
}

export function swapData(store: Store, runId: string, config: RunConfig, bp: Blueprint, areaId: string) {
  return {
    mode: 'swap' as const,
    runId,
    areaKey: `area:${areaId}`,
    pageId: need(store, runId, `page:${pageKeyOf(bp, areaId)}`),
    componentsSection: store.getFigmaNode(runId, 'components:section'),
    componentsPageId: config.design.kit ? store.getFigmaNode(runId, 'page:components') : null,
    frameIds: frameIds(store, runId, bp, areaId),
    kit: config.design.kit ? kitUses(store, runId, config, frameIds(store, runId, bp, areaId)) : [],
  };
}

/** Token variables by hex, so state colours in the kit link to the same variables as the screens. */
function colorVars(store: Store, runId: string, config: RunConfig): Record<string, string> {
  const res = lastTokensResult(store, runId);
  if (!res || !config.design.tokens) return {};
  try {
    const { set } = currentTokens(store, runId, config);
    return Object.fromEntries(
      set.colors.flatMap((c) => (res.variables[c.name] ? [[c.hex, res.variables[c.name]!]] : [])),
    );
  } catch {
    return {};
  }
}

/** The documentation pieces the user keeps on the "for claude" page: where the kit script finds them. */
export function componentPieces(): Record<string, string> {
  let raw: { pieces?: Record<string, { id?: string }> };
  try {
    raw = JSON.parse(
      readFileSync(
        new URL('../../templates/figma/for-claude/components-pieces.json', import.meta.url),
        'utf8',
      ),
    ) as typeof raw;
  } catch {
    throw new AppError('LMC-TPL-001', 'templates/figma/for-claude/components-pieces.json');
  }
  const out: Record<string, string> = {};
  for (const name of [
    'category header',
    'group divider',
    'component block title',
    'row label',
    'column label',
    'surface light',
    'surface dark',
  ]) {
    const id = raw.pieces?.[name]?.id;
    if (!id) throw new AppError('LMC-TPL-002', name);
    out[name] = id;
  }
  // The documentation card is optional in the template: kit draws it plain when the page has none.
  const doc = raw.pieces?.['doc card']?.id;
  if (doc) out['doc card'] = doc;
  return out;
}

export function kitData(store: Store, runId: string, config: RunConfig) {
  const { kit, missing, total } = currentKit(store, runId, config);
  if (total > 0 && missing === total)
    throw new AppError(
      'LMC-ORG-001',
      'No UI facts: these screens were captured before the kit existed. Recapture them (lmcap recapture) with design.kit on.',
    );
  const palette = paletteOfRun(store, runId) ?? { light: '#ffffff', dark: '#000000' };
  const levelRank = (s: { key: string; category: (typeof CATEGORIES)[number] }) =>
    LEVELS.findIndex((l) => l[0] === levelOf(s));
  const sets = [...kit.sets].sort(
    (a, b) =>
      (a.page ?? '').localeCompare(b.page ?? '') ||
      levelRank(a) - levelRank(b) ||
      CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) ||
      b.uses - a.uses,
  );
  // What the site does not have, per section: every catalog entry no set was built for. Only for runs with traits.
  const have = new Set(kit.sets.map((s) => s.name));
  const notFound: Record<string, string[]> = {};
  if (kit.sets.some((s) => s.page))
    for (const e of CATALOG) {
      if (e.section === '01' || have.has(e.name) || [...have].some((n) => n.startsWith(`${e.name} `)))
        continue;
      const id = `${e.section} · ${SECTIONS.find((x) => x.id === e.section)!.title}`;
      (notFound[id] ??= []).push(e.name);
    }
  return {
    mode: 'kit' as const,
    runId,
    pageId: need(store, runId, 'page:components'),
    notFound,
    palette,
    pieces: componentPieces(),
    levels: LEVELS.map(([name, description]) => ({ name, description })),
    // The kit script builds variants from their source layer; the list of every use is for swap only and is large.
    // Each set carries its level, group and the grid worked out in Node (positions, rows, columns).
    kit: {
      ...kit,
      sets: sets.map((s) => {
        const g = gridOf(s);
        return {
          ...s,
          level: levelOf(s),
          group: s.category,
          variants: s.variants.map(({ uses: _uses, ...v }) => v),
          // the findings go into each set's doc text; the script does not need the list
          a11y: undefined,
          grid: gridData(g),
        };
      }),
    },
    colorVars: colorVars(store, runId, config),
  };
}

export function kitAuditData(store: Store, runId: string, config: RunConfig) {
  const { kit } = currentKit(store, runId, config);
  return {
    mode: 'kit-audit' as const,
    pageId: need(store, runId, 'page:components'),
    expectDocs: kit.sets.some((s) => s.doc),
    fid: kit.sets.flatMap((s) => (s.fid ? [{ set: s.name, ...s.fid }] : [])).slice(0, 120),
  };
}

export function iconsData(store: Store, runId: string, bp: Blueprint) {
  return {
    mode: 'icons' as const,
    runId,
    pageId: need(store, runId, 'page:components'),
    frameIds: frameIds(store, runId, bp),
    // The script only uses boxes that carry a name; nameless ones would only make the script longer.
    names: iconList(store, runId)
      .filter((i) => i.name)
      .slice(0, 400),
    maxIcons: 120,
    palette: paletteOfRun(store, runId) ?? { light: '#ffffff', dark: '#000000' },
    pieces: { 'category header': componentPieces()['category header']! },
  };
}
