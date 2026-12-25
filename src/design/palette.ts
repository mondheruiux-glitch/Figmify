import { chroma, hslOf, hueFamily, isNeutral, lightStep, luminance } from './colors.js';
import { contrastRatio } from './contrast.js';
import { COLOR_USES, type ColorUse, type CssVar, type Profile, type TokenSet } from './types.js';

type Measured = Profile['colors'][number];

/** A colour the site's CSS gives an element in a state: hover, focus or pressed. */
export interface StateColor {
  /** The element's own background without the state, if it has one. */
  base: string | null;
  state: 'hover' | 'focus' | 'pressed';
  use: 'fill' | 'text' | 'stroke' | 'outline';
  hex: string;
}

const usesOf = (c: Measured): Record<ColorUse, number> => ({
  text: c.text,
  fill: c.fill,
  stroke: c.stroke,
  icon: c.icon ?? 0,
});

/** `color/blue/500`: hue and lightness, light to dark. Two near colours get two steps, never the same name. */
function primitives(kept: Measured[], cssOf: (hex: string) => string | undefined): TokenSet['colors'] {
  const family = (hex: string) =>
    hex === '#ffffff'
      ? 'white'
      : hex === '#000000'
        ? 'black'
        : isNeutral(hex)
          ? 'neutral'
          : hueFamily(hslOf(hex).h);
  const last = new Map<string, number>();
  const names = new Map<string, string>();
  for (const { hex } of [...kept].sort(
    (a, b) => hslOf(b.hex).l - hslOf(a.hex).l || (a.hex < b.hex ? -1 : 1),
  )) {
    const f = family(hex);
    if (f === 'white' || f === 'black') {
      names.set(hex, `color/${f}`);
      continue;
    }
    const step = Math.max(lightStep(hslOf(hex).l), (last.get(f) ?? 0) + 10);
    last.set(f, step);
    names.set(hex, `color/${f}/${step}`);
  }
  return kept
    .map((c) => {
      const css = cssOf(c.hex);
      const uses = Object.fromEntries(Object.entries(usesOf(c)).filter(([, n]) => n > 0));
      return { name: names.get(c.hex)!, hex: c.hex, n: c.n, ...(css ? { css } : {}), uses };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

/** Statuses are never guessed from a colour, only read from the site's own variable names. */
const STATUS: Array<[RegExp, string]> = [
  [/destruct|danger|error/i, 'danger'],
  [/success|positive/i, 'success'],
  [/warn|caution/i, 'warning'],
  [/(^|-)info(-|$)/i, 'info'],
];
const GROUP: Record<ColorUse, string> = { text: 'text', fill: 'surface', stroke: 'border', icon: 'icon' };

/** Roles, from how the colours are used: one semantic token per colour and use, most important first. */
function roles(kept: Measured[], cssVars: CssVar[], states: StateColor[]): Array<[string, string, ColorUse]> {
  const out: Array<[string, string, ColorUse]> = [];
  const names = new Set<string>();
  const done = new Set<string>();
  const byHex = new Map(kept.map((c) => [c.hex, c]));
  const take = (name: string, hex: string | undefined, use: ColorUse) => {
    if (!hex || !byHex.has(hex) || names.has(name) || done.has(`${use}|${hex}`)) return undefined;
    names.add(name);
    done.add(`${use}|${hex}`);
    out.push([name, hex, use]);
    return hex;
  };
  const left = (use: ColorUse, score = (c: Measured) => usesOf(c)[use]) =>
    kept
      .filter((c) => score(c) > 0 && !done.has(`${use}|${c.hex}`))
      .sort((a, b) => score(b) - score(a) || (a.hex < b.hex ? -1 : 1));

  // The page background covers the most, even when small cards use another colour more often.
  const hasArea = kept.some((c) => (c.area ?? 0) > 0);
  const surface =
    take(
      'surface/default',
      left('fill', (c) => (hasArea ? (c.fill ? (c.area ?? 0) : 0) : c.fill))[0]?.hex,
      'fill',
    ) ?? '#ffffff';
  const onPage = (hex: string) => contrastRatio(hex, surface);

  const buttons = left('fill', (c) =>
    c.fill ? (c.action ?? c.control) * (chroma(c.hex) >= 0.2 ? 3 : 1) : 0,
  ).filter((c) => onPage(c.hex) >= 1.2 && (c.action ?? c.control) * 2 >= c.fill);
  const primary = take('action/primary/default', buttons[0]?.hex, 'fill');
  const secondary = take('action/secondary/default', buttons[1]?.hex, 'fill');
  const hue = primary && !isNeutral(primary) ? hslOf(primary).h : null;
  const isBrand = (hex: string) =>
    hue !== null &&
    !isNeutral(hex) &&
    Math.min(Math.abs(hslOf(hex).h - hue), 360 - Math.abs(hslOf(hex).h - hue)) <= 15;
  for (const [name, base] of [
    ['primary', primary],
    ['secondary', secondary],
  ] as const)
    for (const state of ['hover', 'pressed'] as const)
      take(
        `action/${name}/${state}`,
        base &&
          states.find((s) => s.use === 'fill' && s.state === state && s.base === base && s.hex !== base)?.hex,
        'fill',
      );
  take('border/focus', states.find((s) => s.state === 'focus' && s.use === 'outline')?.hex, 'stroke');

  for (const v of cssVars) {
    const status = STATUS.find(([re]) => re.test(v.name))?.[1];
    const c = byHex.get(v.value);
    if (!status || !c || isNeutral(c.hex) || c.hex === primary) continue;
    for (const use of COLOR_USES) if (usesOf(c)[use] > 0) take(`${GROUP[use]}/${status}`, c.hex, use);
  }

  // Surfaces: what lies above the page, what is quieter than it, and the opposite of it.
  for (const c of left('fill')) {
    if (isBrand(c.hex)) take(c.hex === primary ? 'surface/brand' : 'surface/brand-subtle', c.hex, 'fill');
    else if (!isNeutral(c.hex)) continue;
    else if (onPage(c.hex) >= 7) take('surface/inverse', c.hex, 'fill');
    else if (luminance(c.hex) > luminance(surface))
      take(names.has('surface/raised') ? 'surface/overlay' : 'surface/raised', c.hex, 'fill');
    else take(names.has('surface/subtle') ? 'surface/muted' : 'surface/subtle', c.hex, 'fill');
  }

  const readable = primary ? left('text', (c) => c.onAction ?? 0) : [];
  take(
    'text/on-action',
    readable.find(
      (c) => (c.onAction ?? 0) * 2 >= c.text && onPage(c.hex) < 3 && contrastRatio(c.hex, primary!) >= 2,
    )?.hex,
    'text',
  );
  for (const use of ['text', 'icon'] as const) {
    const list = left(use);
    // The strongest of the often used colours: many sites have more grey small text than dark text.
    const clear = list.filter((c) => onPage(c.hex) >= 4.5 && !isBrand(c.hex));
    const often = clear.filter((c) => usesOf(c)[use] >= usesOf(clear[0]!)[use] * 0.4);
    const main = (often.sort((a, b) => onPage(b.hex) - onPage(a.hex))[0] ?? list[0])?.hex;
    take(use === 'text' ? 'text/primary' : 'icon/default', main, use);
    for (const c of left(use)) {
      if (isBrand(c.hex)) take(`${use}/brand`, c.hex, use);
      else if (onPage(c.hex) < 1.5) take(`${use}/inverse`, c.hex, use);
    }
    // The three most used greys, strongest first.
    left(use)
      .filter((c) => isNeutral(c.hex))
      .slice(0, 3)
      .sort((a, b) => onPage(b.hex) - onPage(a.hex))
      .forEach((c, i) => take(`${use}/${['secondary', 'tertiary', 'muted'][i]}`, c.hex, use));
  }

  const lines = left('stroke').filter((c) => !isBrand(c.hex));
  const line = take('border/default', lines[0]?.hex, 'stroke');
  for (const c of left('stroke')) {
    if (isBrand(c.hex)) take('border/brand', c.hex, 'stroke');
    else if (line && isNeutral(c.hex))
      take(onPage(c.hex) < onPage(line) ? 'border/subtle' : 'border/strong', c.hex, 'stroke');
  }
  return out;
}

/** Share of all uses the tokens should cover before single uses are left out. */
export const COVER = 0.95;

/** The most used values, until almost every use is covered or the limit is reached. `always` marks the ones to keep. */
export function mostUsed<T extends { n: number }>(list: T[], max: number, always: (t: T) => boolean): T[] {
  const total = list.reduce((s, x) => s + x.n, 0);
  const sorted = [...list].sort((a, b) => b.n - a.n);
  const kept = new Set(sorted.filter((x) => x.n >= 2 || always(x)).slice(0, max));
  let covered = [...kept].reduce((s, x) => s + x.n, 0);
  for (const x of sorted) {
    if (kept.size >= max || covered >= total * COVER) break;
    if (kept.has(x)) continue;
    kept.add(x);
    covered += x.n;
  }
  return sorted.filter((x) => kept.has(x));
}

export function colorTokens(
  p: Profile,
  vars: CssVar[],
  max: number,
  states: StateColor[],
  needed: string[] = [],
): Pick<TokenSet, 'colors' | 'semantic'> {
  const kept = mostUsed(
    [...p.colors].sort((a, b) => (a.hex < b.hex ? -1 : 1)),
    max,
    (c) => c.control > 0 || vars.some((v) => v.value === c.hex),
  );
  // Hover and focus colours are not on any captured layer, but the components' state variants need them.
  const have = new Set(kept.map((c) => c.hex));
  for (const hex of [...states.map((s) => s.hex), ...needed])
    if (!have.has(hex) && kept.length < Math.min(max + 16, 80)) {
      have.add(hex);
      const seen = p.colors.find((c) => c.hex === hex);
      kept.push(seen ?? { hex, n: 0, text: 0, fill: 0, stroke: 0, control: 0 });
    }
  const colors = primitives(kept, (hex) => {
    const hits = vars.filter((v) => v.value === hex);
    return hits.length === 1 ? hits[0]!.name : undefined;
  });
  const byHex = new Map(colors.map((c) => [c.hex, c]));
  const semantic = roles(kept, vars, states).map(([name, hex, use]) => ({
    name,
    ref: byHex.get(hex)!.name,
    use,
    n: byHex.get(hex)!.uses?.[use] ?? 0,
  }));
  const order = ['text', 'surface', 'action', 'border', 'icon'];
  const rank = (name: string) => order.indexOf(name.split('/')[0]!);
  return { colors, semantic: semantic.sort((a, b) => rank(a.name) - rank(b.name)) };
}
