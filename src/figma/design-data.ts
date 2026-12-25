import { AppError } from '../errors.js';
import type { RunConfig } from '../config/schema.js';
import { codeNames } from '../design/export.js';
import { readFileSync } from 'node:fs';
import { currentKit, iconList, paletteOfRun } from '../design/kit-state.js';
import { CATALOG, SECTIONS } from '../design/catalog.js';
import { gridData, gridOf } from '../design/kit-grid.js';
import { LEVELS, levelOf } from '../design/kit-levels.js';
import { CATEGORIES } from '../design/kit-types.js';
import { contrastRatio } from '../design/contrast.js';
import { cssVarsOf, currentTokens, lastTokensResult, latestProfiles } from '../design/state.js';
import { NEAR } from '../design/tokens.js';
import { COLOR_USES, type ColorUse, type Profile, type TokenSet } from '../design/types.js';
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

/** Where Figma offers a colour, per use: a text colour only on text, a border only on strokes. */
const SCOPES: Record<ColorUse, string[]> = {
  text: ['TEXT_FILL'],
  fill: ['FRAME_FILL', 'SHAPE_FILL'],
  stroke: ['STROKE_COLOR'],
  icon: ['SHAPE_FILL', 'STROKE_COLOR'],
};
const USE_WORDS: Record<ColorUse, string> = { text: 'text', fill: 'fill', stroke: 'border', icon: 'icon' };
/** On white and on black, with the WCAG level for normal text. */
const contrastOn = (hex: string) =>
  (
    [
      ['white', '#ffffff'],
      ['black', '#000000'],
    ] as const
  )
    .map(([name, bg]) => {
      const r = Math.floor(contrastRatio(hex, bg) * 10) / 10;
      return `${r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'large text' : 'no text'} on ${name} (${r}:1)`;
    })
    .join(' · ');

export function tokensData(store: Store, runId: string, config: RunConfig, bp: Blueprint) {
  const { set } = currentTokens(store, runId, config);
  const prev = lastTokensResult(store, runId);
  const code = codeNames(set);
  const vars = cssVarsOf(store, runId);
  const byName = new Map(set.colors.map((c) => [c.name, c]));
  const areaName = new Map(bp.areas.map((a) => [`area:${a.id}`, a.name]));
  const profiles = [...latestProfiles(store, runId)];
  /** The three areas that use it most. */
  const where = (count: (p: Profile) => number) =>
    profiles
      .map(([key, p]) => ({ name: areaName.get(key) ?? '', n: count(p) }))
      .filter((x) => x.n > 0 && x.name)
      .sort((a, b) => b.n - a.n)
      .slice(0, 3)
      .map((x) => x.name.slice(0, 40))
      .join(', ');
  const used = (n: number, places: string) =>
    n ? `Used ${n}×${places ? ` · ${places}` : ''}` : 'Not on a captured screen';
  const css = (test: (v: string) => boolean) => {
    const names = vars.filter((v) => test(v.value)).map((v) => v.name);
    return names.length ? `On the site: ${names.slice(0, 4).join(', ')}` : '';
  };
  const about = (...parts: string[]) => parts.filter(Boolean).join('\n');
  const lengths = (list: TokenSet['space'], key: 'space' | 'radius') =>
    list.map((t) => ({
      name: t.name,
      v: t.v,
      code: code[t.name]!,
      about: css((x) => !!t.css && x === `${t.v}px`),
      used: used(t.n, t.v ? where((p) => sum(p[key].filter((x) => Math.abs(x.v - t.v) <= NEAR))) : ''),
    }));
  return {
    mode: 'tokens' as const,
    runId,
    host: new URL(store.getRun(runId).startUrl).host,
    pageId: need(store, runId, 'page:tokens'),
    collectionId: prev?.collectionId ?? null,
    semanticId: prev?.semanticId ?? null,
    previous: prev
      ? { variables: prev.variables, textStyles: prev.textStyles, effectStyles: prev.effectStyles }
      : null,
    raw: set.raw ?? { space: 0, radius: 0 },
    colors: set.colors.map((c) => {
      // Offered only for the uses that have no role of their own; a colour with a role is hidden in the pickers.
      const roles = new Set(set.semantic.filter((s) => s.ref === c.name).map((s) => s.use));
      const uses = c.uses ? COLOR_USES.filter((u) => c.uses![u]) : set.semantic.length ? [] : [...COLOR_USES];
      return {
        name: c.name,
        hex: c.hex,
        code: code[c.name]!,
        scopes: [...new Set(uses.filter((u) => !roles.has(u)).flatMap((u) => SCOPES[u]))],
        about: css((v) => v === c.hex),
        used: used(
          c.n,
          where((p) => sum(p.colors.filter((x) => x.hex === c.hex))),
        ),
      };
    }),
    semantic: set.semantic.map((s) => {
      const c = byName.get(s.ref)!;
      const use = s.use;
      return {
        name: s.name,
        ref: s.ref,
        hex: c.hex,
        // Developers see the site's own variable when there is one.
        code: c.css ?? code[s.name]!,
        scopes: SCOPES[use],
        about: about(
          `For ${USE_WORDS[use]} colours.`,
          css((v) => v === c.hex),
        ),
        contrast: contrastOn(c.hex),
        used: used(
          s.n,
          where((p) => p.colors.filter((x) => x.hex === c.hex).reduce((n, x) => n + (x[use] ?? 0), 0)),
        ),
      };
    }),
    space: lengths(set.space, 'space'),
    radius: lengths(set.radius, 'radius'),
    text: set.text.map((t) => {
      const names = [{ family: t.family, style: t.style }, ...(t.from ?? [])];
      const is = (x: Profile['type'][number]) =>
        x.size === t.size &&
        x.lh === t.lh &&
        x.ls === t.ls &&
        names.some((f) => f.family === x.family && f.style === x.style);
      return {
        name: t.name,
        font: t.substitute ?? { family: t.family, style: t.style },
        /** The font of the site when Figma does not have it. */
        missing: t.substitute || !t.installed ? `${t.family} ${t.style}`.slice(0, 80) : null,
        size: t.size,
        lh: t.lh,
        ls: t.ls,
        about: t.use && t.use !== 'text' ? `On the site: ${TEXT_USE[t.use] ?? t.use}` : '',
        used: used(
          t.n,
          where((p) => sum(p.type.filter(is))),
        ),
      };
    }),
    shadows: set.shadows.map((s) => ({
      name: s.name,
      layers: shadowLayers(s),
      used: used(
        s.n,
        where((p) => sum(p.shadows.filter((x) => x.key === shadowKey(s)))),
      ),
    })),
  };
}
const TEXT_USE: Record<string, string> = {
  h1: 'heading 1',
  h2: 'heading 2',
  h3: 'heading 3',
  h4: 'heading 4',
  h5: 'heading 5',
  h6: 'heading 6',
  body: 'paragraphs',
  button: 'buttons',
  link: 'links',
  label: 'form labels',
};
const sum = (list: Array<{ n: number }>) => list.reduce((s, x) => s + x.n, 0);

type Shadow = TokenSet['shadows'][number];
const shadowLayers = (s: Shadow) =>
  [s, ...(s.more ?? [])].map(({ x, y, blur, spread, hex, alpha }) => ({ x, y, blur, spread, hex, alpha }));
const shadowKey = (s: Shadow) =>
  shadowLayers(s)
    .map((l) => [l.x, l.y, l.blur, l.spread, l.hex, l.alpha].join(','))
    .join(';');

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
            // The roles, because components use those; the primitives are on the Design tokens page.
            colors: (set.semantic.length
              ? set.semantic.map((c) => ({ name: c.name, hex: hexOf(set, c.ref) }))
              : set.colors
            )
              .slice(0, 32)
              .map((c) => ({ name: c.name, hex: c.hex, id: idOf(res.variables, c.name) })),
            text: set.text.slice(0, 12).map((t) => ({
              name: t.name,
              ...(t.substitute ?? { family: t.family, style: t.style }),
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
    near: NEAR,
    colors: [
      ...pick(set.semantic, res.variables, (t, id) => ({ hex: hexOf(set, t.ref), use: t.use, id })),
      ...pick(set.colors, res.variables, (t, id) => ({ hex: t.hex, id })),
    ],
    space: pick(set.space, res.variables, (t, id) => ({ v: t.v, id })),
    radius: pick(set.radius, res.variables, (t, id) => ({ v: t.v, id })),
    // A substitute font would change the screen, so texts in a font Figma does not have stay as they are.
    text: pick(
      set.text.filter((t) => t.installed),
      res.textStyles,
      (t, id) =>
        [{ family: t.family, style: t.style }, ...(t.from ?? [])].map((f) => ({
          ...f,
          size: t.size,
          lh: t.lh,
          ls: t.ls,
          font: { family: t.family, style: t.style },
          id,
        })),
    ).flat(),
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

const hexOf = (set: TokenSet, name: string) => set.colors.find((c) => c.name === name)!.hex;

/** Token variables by hex, and by `use|hex` for the roles, so state colours in the kit link to the same variables as the screens. */
function colorVars(store: Store, runId: string, config: RunConfig): Record<string, string> {
  const res = lastTokensResult(store, runId);
  if (!res || !config.design.tokens) return {};
  try {
    const { set } = currentTokens(store, runId, config);
    const id = (name: string) => res.variables[name];
    return Object.fromEntries([
      ...set.colors.flatMap((c) => (id(c.name) ? [[c.hex, id(c.name)!]] : [])),
      ...set.semantic.flatMap((s) => (id(s.name) ? [[`${s.use}|${hexOf(set, s.ref)}`, id(s.name)!]] : [])),
    ]);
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
