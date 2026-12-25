import type { DesignConfig } from '../config/schema.js';
import type { KitNeeds } from './kit-tokens.js';
import { colorTokens, type StateColor } from './palette.js';
import { textTokens } from './typography.js';
import type { CssVar, Profile, TokenSet } from './types.js';

const fmt = (v: number) => String(Math.round(v * 100) / 100).replace('.', '_');

/** A layer is linked to a number token within this many pixels: the browser's rounding, not a visible change. */
export const NEAR = 0.05;
/** Pills are measured as one value. */
const FULL = 999;

/** Values only components need, on top of the limit. */
const MORE = 10;

type Measured = Array<{ v: number; n: number }>;
type Length = { v: number; n: number; css?: string };

/**
 * The values a scale is made of. Browsers lay out in fractions, so 15.98 counts as 16 and 8.94 is no step of any scale:
 * it stays on its layer and is counted in `raw`. A fraction is a token only when the site declares it.
 */
function scale(
  list: Measured,
  vars: CssVar[],
  css: RegExp,
  fits: (v: number, share: number) => boolean,
  max: number,
  needed: Measured = [],
): { kept: Length[]; raw: number } {
  const total = list.reduce((s, x) => s + x.n, 0);
  const declared = new Map<number, string[]>();
  for (const x of vars)
    if (css.test(x.name) && /^[\d.]+px$/.test(x.value)) {
      const v = parseFloat(x.value);
      if (v > 0) declared.set(v, [...(declared.get(v) ?? []), x.name]);
    }
  const sums = new Map<number, number>();
  for (const { v, n } of list) {
    if (v <= 0) continue;
    const own = [...declared.keys()].find((d) => Math.abs(d - v) <= NEAR);
    const at = own ?? (Math.abs(v - Math.round(v)) <= NEAR ? Math.round(v) : 0);
    if (at) sums.set(at, (sums.get(at) ?? 0) + n);
  }
  const good = [...sums]
    .map(([v, n]) => ({ v, n }))
    .filter((x) => declared.has(x.v) || (x.n >= 2 && fits(x.v, x.n / total)))
    .sort((a, b) => b.n - a.n || a.v - b.v);
  const kept = good.slice(0, max);
  const raw = total - kept.reduce((s, x) => s + x.n, 0);
  // A component is as exact as its tokens: a value more than a pixel from every token becomes one.
  const far = (v: number) => !kept.some((k) => Math.abs(k.v - v) <= 1 || (k.v >= FULL && v >= FULL));
  for (const x of needed) if (kept.length < max + MORE && far(x.v)) kept.push(x);
  return {
    raw,
    kept: kept
      .sort((a, b) => a.v - b.v)
      .map((x) => {
        const names = declared.get(x.v) ?? [];
        return names.length === 1 ? { ...x, css: names[0]! } : x;
      }),
  };
}

/** The step the site's spacing follows: 4 on most sites, 5 on some, otherwise 2 or 1. */
export function stepOf(list: Measured): number {
  const whole = list.filter((x) => x.v > 0 && Math.abs(x.v - Math.round(x.v)) <= NEAR);
  const total = whole.reduce((s, x) => s + x.n, 0);
  const share = (step: number) =>
    whole.filter((x) => Math.round(x.v) % step === 0).reduce((s, x) => s + x.n, 0) / (total || 1);
  const [a, b] = [share(4), share(5)];
  if (Math.max(a, b) >= 0.6) return a >= b ? 4 : 5;
  return share(2) >= 0.6 ? 2 : 1;
}

/** Off the scale, but used so often that it is a decision of the site and not an accident. */
const OFTEN = 0.05;

function spaceTokens(p: Profile, vars: CssVar[], max: number, needed: Measured) {
  const step = stepOf(p.space);
  const { kept, raw } = scale(
    p.space,
    vars,
    /spac|gap|gutter|padding|inset/i,
    (v, share) => v % step === 0 || share >= OFTEN,
    max,
    needed,
  );
  return { space: kept.map((s) => ({ name: `space/${fmt(s.v)}`, ...s })), raw };
}

const SIZES = ['sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl'];
function radiusTokens(p: Profile, vars: CssVar[], max: number, needed: Measured) {
  const { kept, raw } = scale(
    p.radius,
    vars,
    /radius|rounded/i,
    (v, share) => v >= FULL || v % 2 === 0 || share >= OFTEN,
    max,
    needed,
  );
  let step = 0;
  const radius = kept.map((r) => ({
    name: r.v >= FULL ? 'radius/full' : `radius/${SIZES[step++] ?? fmt(r.v)}`,
    ...r,
  }));
  return { radius: radius.length ? [{ name: 'radius/none', v: 0, n: 0 }, ...radius].slice(0, 12) : [], raw };
}

const ELEVATIONS = ['sm', 'md', 'lg', 'xl'];

export function deriveTokens(
  p: Profile,
  cssVars: CssVar[],
  limits: DesignConfig,
  states: StateColor[] = [],
  needs: KitNeeds = { space: [], radius: [], colors: [], fonts: [] },
): TokenSet {
  // The names come from the website: a name that is not plain ASCII is not used.
  const vars = [
    ...new Map(cssVars.filter((v) => /^--[a-z0-9_-]{1,60}$/i.test(v.name)).map((v) => [v.name, v])).values(),
  ].sort((a, b) => (a.name < b.name ? -1 : 1));
  const { space, raw: rawSpace } = spaceTokens(p, vars, limits.maxSpacing, needs.space);
  const { radius, raw: rawRadius } = radiusTokens(p, vars, limits.maxRadii, needs.radius);
  const shadows = p.shadows
    .filter((s) => s.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, limits.maxShadows)
    .sort((a, b) => a.blur - b.blur)
    .map(({ key: _key, ...s }, i) => ({ name: `shadow/${ELEVATIONS[i] ?? i + 1}`, ...s }));
  return {
    version: 1,
    ...colorTokens(p, vars, limits.maxColors, states, needs.colors),
    text: textTokens(p, limits.maxTextStyles, needs.fonts),
    space,
    radius,
    shadows,
    raw: { space: rawSpace, radius: rawRadius },
  };
}
