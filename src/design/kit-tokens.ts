import { apart, nearestColor } from './colors.js';
import { propertiesOf, sizesOf } from './docs.js';
import { weightOf } from './export.js';
import { variantKey } from './kit.js';
import type { Font, FramePart, Kit, KitSet, KitVariant, Part } from './kit-types.js';
import type { TokenSet } from './types.js';

/** How components meet the design tokens: what they need, and the token nearest to what was measured. */

export interface KitNeeds {
  space: Array<{ v: number; n: number }>;
  radius: Array<{ v: number; n: number }>;
  /** Colours, most used first. */
  colors: string[];
  /** Text settings, most used first. */
  fonts: Font[];
}

const PILL = 999;
const PLAIN = new Set(['Medium', 'Default', 'Primary']);
const parts = (kit: Kit): Part[] => {
  const out: Part[] = [];
  const walk = (p: Part) => {
    out.push(p);
    if (p.p === 'frame') p.kids.forEach(walk);
  };
  kit.sets.forEach((s) => s.variants.forEach((v) => walk(v.part)));
  return out;
};
const colorsIn = (p: Part) => (p.p === 'frame' ? [p.fill, p.stroke, p.ring?.c] : 'c' in p ? [p.c] : []);

/** The spacing, corners and colours the components use, so each of them gets a token. */
export function needsOf(kit: Kit): KitNeeds {
  const space = new Map<number, number>();
  const radius = new Map<number, number>();
  const colors = new Map<string, number>();
  const fonts = new Map<string, number>();
  const add = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const p of parts(kit)) {
    if (p.p === 'frame') for (const v of new Set([p.gap, ...p.pad])) if (v > 0) add(space, Math.round(v));
    if ('r' in p && p.r) add(radius, p.r >= PILL ? 9999 : Math.round(p.r));
    if (p.p === 'text') add(fonts, JSON.stringify(p.f));
    for (const c of colorsIn(p)) if (c) add(colors, c.slice(0, 7));
  }
  // 17 is 16 and a border: next to a step of the scale it is no step of its own.
  const odd = (m: Map<number, number>, v: number) =>
    v % 2 === 1 && [v - 1, v + 1].some((x) => x % 4 === 0 && m.has(x));
  const list = (m: Map<number, number>) =>
    [...m]
      .filter(([v]) => !odd(m, v))
      .map(([v, n]) => ({ v, n }))
      .sort((a, b) => b.n - a.n || a.v - b.v);
  return {
    space: list(space),
    radius: list(radius),
    colors: [...colors].sort((a, b) => b[1] - a[1]).map(([c]) => c),
    fonts: [...fonts].sort((a, b) => b[1] - a[1]).map(([f]) => JSON.parse(f) as Font),
  };
}

const nearest = (v: number, list: number[]) =>
  list.reduce((best, x) => {
    const d = Math.abs(x - v) - Math.abs(best - v);
    return d < 0 || (d === 0 && x % 4 === 0) ? x : best;
  }, list[0]!);

/** A colour that is off by this much per channel is another colour, and keeps its own value. */
const NEAR_COLOR = 10;

/** The kit with every measured value moved to its nearest token. Without tokens of a kind the values stay. */
export function snapKit(kit: Kit, set: TokenSet): Kit {
  const space = [0, ...set.space.map((t) => t.v)];
  const corners = set.radius.map((t) => t.v).filter((v) => v < PILL);
  const full = set.radius.find((t) => t.v >= PILL)?.v;
  const hexes = set.colors.map((c) => c.hex);
  const gap = (v: number) => (space.length > 1 ? nearest(v, space) : v);
  const corner = (v: number) =>
    v >= PILL ? (full ?? 9999) : corners.length ? nearest(v, [0, ...corners]) : v;
  const color = (c: string) => {
    const [hex, alpha] = [c.slice(0, 7), c.slice(7)];
    if (hexes.includes(hex) || !hexes.length) return c;
    const best = nearestColor(hex, hexes);
    return apart(best, hex) <= NEAR_COLOR ? best + alpha : c;
  };
  // Set → old variant key → the variant that took its place.
  const moved = new Map<string, Map<string, string>>();
  const snap = <T extends Part>(p: T): T => {
    const out = { ...p } as Part;
    if (out.p === 'frame') {
      out.gap = gap(out.gap);
      out.pad = out.pad.map(gap) as FramePart['pad'];
      out.kids = out.kids.map(snap);
      if (out.fill) out.fill = color(out.fill);
      if (out.stroke) out.stroke = color(out.stroke);
      if (out.ring) out.ring = { ...out.ring, c: color(out.ring.c) };
    } else if ('c' in out && out.c) out.c = color(out.c);
    if (out.p === 'use') out.v = moved.get(out.set)?.get(out.v) ?? out.v;
    if ('r' in out && out.r) out.r = corner(out.r);
    return out as T;
  };
  return {
    ...kit,
    // Sets come after the smaller ones they are made of, so those have already moved.
    sets: kit.sets.map((s) => {
      const { variants, keys } = joinAlike(
        s.variants.map((v) => ({ ...v, part: snap(v.part) })),
        set.text,
      );
      moved.set(s.key, keys);
      const joined = variants.length < s.variants.length;
      return {
        ...s,
        variants,
        a11y: s.a11y.flatMap((f) => {
          const at = keys.get(f.variant) ?? f.variant;
          return at === f.variant || !s.a11y.some((o) => o.variant === at && o.rule === f.rule)
            ? [{ ...f, variant: at }]
            : [];
        }),
        doc: {
          ...s.doc,
          sizes: sizesOf(variants),
          ...(joined
            ? {
                properties: propertiesOf(variants),
                notes: s.doc.notes.filter(
                  (n) => !n.startsWith('On the site only') || variants.some((v) => v.from === 'combined'),
                ),
              }
            : {}),
        },
      };
    }),
  };
}

const isDefault = (v: KitVariant) => (v.props.State ?? 'Default') === 'Default';
/**
 * What a variant looks like once its texts have their styles. The words do not count, and neither do widths: a footer
 * that is only narrower on a phone is the same component.
 */
const lookOf = (part: Part, text: TokenSet['text']) =>
  JSON.stringify(part, (k, x: unknown) => {
    if (['src', 's', 'w', 'min', 'max'].includes(k)) return undefined;
    return k === 'f' && Array.isArray(x) ? (styleFor(x as Font, text) ?? x) : x;
  });

/** The part of a variant that stands for several: as narrow and as wide as any of them. */
function stretched(part: KitVariant['part'], all: KitVariant[]): KitVariant['part'] {
  const of = (k: 'min' | 'max') => all.flatMap((v) => v.part[k] ?? []);
  return {
    ...part,
    ...(of('min').length ? { min: Math.min(...of('min')) } : {}),
    ...(of('max').length ? { max: Math.max(...of('max')) } : {}),
  };
}

/** Sizes or looks that became the same on the tokens are one. Returns the variants left, and where each old key went. */
function joinAlike(variants: KitVariant[], text: TokenSet['text']) {
  let now = variants.map((v) => ({ ...v, was: [v.key] }));
  const without = (props: KitVariant['props'], axis: string) =>
    JSON.stringify(Object.entries(props).filter(([k]) => k !== axis));
  for (const axis of ['Size', 'Variant'] as const) {
    const looks = (value: string) =>
      JSON.stringify(
        now
          .filter((v) => v.props[axis] === value && isDefault(v))
          .map((v) => [without(v.props, axis), v.surface, lookOf(v.part, text)])
          .sort(),
      );
    const kept = new Map<string, string>();
    const into = new Map<string, string>();
    const names = [...new Set(now.flatMap((v) => v.props[axis] ?? []))];
    // The plain names stay when they are one of the two.
    for (const n of names.sort((a, b) => Number(PLAIN.has(b)) - Number(PLAIN.has(a)))) {
      const look = looks(n);
      if (!kept.has(look)) kept.set(look, n);
      into.set(n, kept.get(look)!);
    }
    if (kept.size === names.length) continue;
    const left: typeof now = [];
    for (const v of now.filter((x) => into.get(x.props[axis]!) === x.props[axis])) {
      const rest = without(v.props, axis);
      const same = now.filter(
        (o) => into.get(o.props[axis]!) === v.props[axis] && without(o.props, axis) === rest,
      );
      const props = { ...v.props };
      if (kept.size === 1) delete props[axis];
      const uses = same.flatMap((o) => o.uses ?? []);
      left.push({
        ...v,
        part: stretched(v.part, same),
        props,
        ...(uses.length ? { uses } : {}),
        was: same.flatMap((o) => o.was),
      });
    }
    now = left;
  }
  const keys = new Map<string, string>();
  const out = now.map(({ was, ...v }) => {
    const props = Object.keys(v.props).length ? v.props : { State: 'Default' };
    const key = variantKey(props);
    for (const k of was) keys.set(k, key);
    return { ...v, props, key };
  });
  return { variants: out, keys };
}

/** The text style nearest to a measured font: its size first, then its line height, weight and family. */
export function styleFor([size, weight, lh, family]: Font, text: TokenSet['text']): string | null {
  const off = (t: TokenSet['text'][number]) => {
    const names = [t.family, ...(t.from ?? []).map((f) => f.family)];
    return (
      Math.abs(t.size - size) * 10 +
      Math.abs((t.lh ?? size * 1.2) - lh) * 2 +
      Math.abs(weightOf(t.style) - weight) / 50 +
      (names.some((n) => n.toLowerCase() === family.toLowerCase()) ? 0 : 3) +
      (/italic|oblique/i.test(t.style) ? 5 : 0)
    );
  };
  const best = [...text].sort((a, b) => off(a) - off(b))[0];
  // A size far from every style is a style of its own: such a text keeps its font settings.
  return best && Math.abs(best.size - size) <= Math.max(1, size * 0.15) ? best.name : null;
}
