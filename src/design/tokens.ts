import type { DesignConfig } from '../config/schema.js';
import { hslOf, hueFamily, lightStep, luminance } from './colors.js';
import { TokenName, type CssVar, type Profile, type TokenSet } from './types.js';

const NAME = TokenName;

/**
 * `--color-brand-primary` → `color/brand/primary`. A name that is not plain `[a-z0-9-]` after lower-casing is
 * dropped, because CSS names come from the website and are data, not instructions.
 */
export function cssToName(css: string): string | null {
  if (!/^--[a-z0-9-]+$/i.test(css)) return null;
  const name = css
    .slice(2)
    .toLowerCase()
    .replace(/-+/g, '/')
    .replace(/^\/|\/$/g, '');
  return NAME.safeParse(name).success ? name : null;
}

const fmt = (v: number) => String(Math.round(v * 100) / 100).replace('.', '_');
const unique = (taken: Set<string>, base: string) => {
  let name = base.slice(0, 40);
  for (let i = 2; taken.has(name); i++) name = `${base.slice(0, 36)}-${i}`;
  taken.add(name);
  return name;
};

function uniqueCss(vars: CssVar[], pick: (v: CssVar) => boolean, value: string): string | null {
  const hits = vars.filter((v) => pick(v) && v.value === value);
  return hits.length === 1 ? hits[0]!.name : null;
}

function colors(p: Profile, vars: CssVar[], max: number): TokenSet['colors'] {
  const kept = p.colors
    .filter((c) => c.n >= 2 || vars.some((v) => v.value === c.hex))
    .sort((a, b) => b.n - a.n || (a.hex < b.hex ? -1 : 1))
    .slice(0, max);
  const taken = new Set<string>();
  const out = new Map<string, TokenSet['colors'][number]>();
  const unnamed = new Set(kept.map((c) => c.hex));
  for (const c of kept) {
    const css = uniqueCss(vars, (v) => v.value.startsWith('#'), c.hex);
    const name = css ? cssToName(css) : null;
    if (css && name) {
      out.set(c.hex, { name: unique(taken, name), hex: c.hex, n: c.n, css });
      unnamed.delete(c.hex);
    }
  }
  const byHex = new Map(kept.map((c) => [c.hex, c]));
  const take = (role: string, pick: (hexes: string[]) => string | undefined) => {
    const hex = pick([...unnamed]);
    if (!hex) return undefined;
    unnamed.delete(hex);
    out.set(hex, { name: unique(taken, role), hex, n: byHex.get(hex)!.n });
    return hex;
  };
  const best = (hexes: string[], score: (h: string) => number) =>
    hexes.filter((h) => score(h) > 0).sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1))[0];
  const textPrimary = take('text/primary', (h) => best(h, (x) => byHex.get(x)!.text));
  take('brand/primary', (h) =>
    best(h, (x) => {
      const { s, l } = hslOf(x);
      return s >= 0.35 && l >= 0.15 && l <= 0.85 ? byHex.get(x)!.control * 1000 + byHex.get(x)!.n : 0;
    }),
  );
  take('text/secondary', (h) =>
    best(h, (x) =>
      byHex.get(x)!.text > 0 && (!textPrimary || Math.abs(luminance(x) - luminance(textPrimary)) >= 0.1)
        ? byHex.get(x)!.text
        : 0,
    ),
  );
  take('surface/default', (h) => best(h, (x) => byHex.get(x)!.fill));
  take('border/default', (h) => best(h, (x) => byHex.get(x)!.stroke));
  for (const hex of [...unnamed].sort((a, b) => byHex.get(b)!.n - byHex.get(a)!.n)) {
    const { h, s, l } = hslOf(hex);
    out.set(hex, {
      name: unique(taken, `${s < 0.15 ? 'neutral' : hueFamily(h)}/${lightStep(l)}`),
      hex,
      n: byHex.get(hex)!.n,
    });
  }
  return kept.map((c) => out.get(c.hex)!);
}

const HEADING = /^h([1-6])$/;
function text(p: Profile, max: number): TokenSet['text'] {
  const kept = p.type
    .filter((t) => t.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, max);
  const body = kept
    .filter((t) => t.role === 'body' || t.role === 'text')
    .sort((a, b) => b.size - a.size || b.n - a.n);
  const RANK = ['lg', 'md', 'sm', 'xs'];
  const base = new Map<(typeof kept)[number], string>();
  for (const t of kept) {
    const h = HEADING.exec(t.role);
    if (h) base.set(t, `heading/h${h[1]}`);
    else if (['button', 'link', 'label'].includes(t.role)) base.set(t, t.role);
  }
  body.forEach((t, i) => base.set(t, i < RANK.length ? `body/${RANK[i]}` : `text/${fmt(t.size)}`));
  const order = (t: (typeof kept)[number]) => {
    const h = HEADING.exec(t.role);
    return h ? Number(h[1]) : t.role === 'body' || t.role === 'text' ? 20 : 10;
  };
  const sorted = [...kept].sort((a, b) => order(a) - order(b) || b.size - a.size || b.n - a.n);
  const taken = new Set<string>();
  return sorted.map((t) => {
    let name = base.get(t)!;
    if (taken.has(name)) name = `${name}-${fmt(t.size)}`;
    return {
      name: unique(taken, name),
      family: t.family,
      style: t.style,
      size: t.size,
      lh: t.lh,
      ls: t.ls,
      n: t.n,
      installed: t.installed,
    };
  });
}

function lengths(
  list: Array<{ v: number; n: number }>,
  vars: CssVar[],
  max: number,
  isRadius: boolean,
): Array<{ v: number; n: number; css?: string }> {
  const cssFor = (v: number) =>
    uniqueCss(vars, (x) => x.value.endsWith('px') && /radius|rounded/i.test(x.name) === isRadius, `${v}px`);
  return list
    .filter((x) => x.v > 0 && (x.n >= 2 || cssFor(x.v)))
    .sort((a, b) => b.n - a.n || a.v - b.v)
    .slice(0, max)
    .sort((a, b) => a.v - b.v)
    .map((x) => {
      const css = cssFor(x.v);
      return css ? { ...x, css } : { ...x };
    });
}

export function deriveTokens(p: Profile, cssVars: CssVar[], limits: DesignConfig): TokenSet {
  const vars = [...new Map(cssVars.map((v) => [v.name, v])).values()].sort((a, b) =>
    a.name < b.name ? -1 : 1,
  );
  const spaceTaken = new Set<string>();
  const space = lengths(p.space, vars, limits.maxSpacing, false).map((s) => ({
    name: unique(spaceTaken, (s.css && cssToName(s.css)) || `space/${fmt(s.v)}`),
    ...s,
  }));
  const sizes = ['sm', 'md', 'lg', 'xl', '2xl', '3xl'];
  let step = 0;
  const radiusTaken = new Set<string>();
  const radius = lengths(p.radius, vars, limits.maxRadii, true).map((r) => ({
    name: unique(
      radiusTaken,
      (r.css && cssToName(r.css)) || (r.v >= 999 ? 'radius/full' : `radius/${sizes[step++] ?? fmt(r.v)}`),
    ),
    ...r,
  }));
  const shadowNames = ['sm', 'md', 'lg', 'xl'];
  const shadows = p.shadows
    .filter((s) => s.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, limits.maxShadows)
    .sort((a, b) => a.blur - b.blur)
    .map((s, i) => ({
      name: `shadow/${shadowNames[i] ?? i + 1}`,
      x: s.x,
      y: s.y,
      blur: s.blur,
      spread: s.spread,
      hex: s.hex,
      alpha: s.alpha,
      n: s.n,
    }));
  return {
    version: 1,
    colors: colors(p, vars, limits.maxColors),
    text: text(p, limits.maxTextStyles),
    space,
    radius,
    shadows,
  };
}
