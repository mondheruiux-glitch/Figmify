import { mostUsed } from './palette.js';
import { weightOf } from './export.js';
import type { Font } from './kit-types.js';
import type { Profile, TokenSet } from './types.js';

type Measured = Profile['type'][number];
type TextToken = TokenSet['text'][number];
type Group = 'display' | 'heading' | 'title' | 'body' | 'label' | 'caption';
const GROUPS: Group[] = ['display', 'heading', 'title', 'body', 'label', 'caption'];

/** What a text is for, from the HTML it came from and its size. */
function groupOf(t: { role: string; size: number }): Group {
  const heading = /^h[1-6]$/.test(t.role);
  if (['button', 'link', 'label'].includes(t.role)) return 'label';
  if (t.size >= 40) return 'display';
  if (heading) return t.size >= 20 ? 'heading' : 'title';
  if (t.size >= 20) return 'title';
  return t.size <= 12 ? 'caption' : 'body';
}

/** Text styles only components need, on top of the limit. */
const MORE = 6;

const UP = ['md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl'];
const DOWN = ['md', 'sm', 'xs', '2xs', '3xs', '4xs'];
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const WEIGHTS: Record<number, string> = {
  100: 'thin',
  200: 'extralight',
  300: 'light',
  400: 'regular',
  500: 'medium',
  600: 'semibold',
  700: 'bold',
  800: 'extrabold',
  900: 'black',
};
const weightName = (style: string) =>
  WEIGHTS[weightOf(style)] + (/italic|oblique/i.test(style) ? '-italic' : '');

/**
 * Text styles in six groups. In a group `md` is the most used size, with the other sizes above and below it. Another
 * weight, family or line height of the same size says so in its name: `body/md-semibold`.
 */
export function textTokens(p: Profile, max: number, needed: Font[] = []): TextToken[] {
  // Two spellings of one font are one style.
  const merged = new Map<string, Omit<TextToken, 'name'> & { role: string; top: number }>();
  for (const t of p.type) {
    const real = t.installed && t.font ? t.font : { family: t.family, style: t.style };
    const key = [real.family, real.style, t.size, t.lh, t.ls].join('|');
    const spelling = real.family !== t.family || real.style !== t.style;
    const from = spelling ? [{ family: t.family, style: t.style }] : [];
    const e = merged.get(key);
    if (!e)
      merged.set(key, {
        ...real,
        size: t.size,
        lh: t.lh,
        ls: t.ls,
        n: t.n,
        installed: t.installed,
        from,
        ...(!t.installed && t.font ? { substitute: t.font } : {}),
        role: t.role,
        top: t.n,
      });
    else {
      e.n += t.n;
      e.from = [...e.from!, ...from].slice(0, 12);
      if (t.n > e.top) {
        e.role = t.role;
        e.top = t.n;
      }
    }
  }
  const kept = mostUsed([...merged.values()], max, (t) => ['button', 'link', 'label'].includes(t.role));
  // What the components are set in, also when a page shows it once.
  for (const [size, weight, lh] of needed) {
    const has = (t: Omit<TextToken, 'name'>) =>
      Math.abs(t.size - size) < 0.5 && weightOf(t.style) === weight && Math.abs((t.lh ?? lh) - lh) <= 1;
    const seen = [...merged.values()].find(has);
    if (seen && kept.length < max + MORE && !kept.some(has)) kept.push(seen);
  }
  const out: TextToken[] = [];
  const taken = new Set<string>();
  for (const group of GROUPS) {
    const mine = kept.filter((t) => groupOf(t) === group); // most used first
    const uses = new Map<number, number>();
    for (const t of mine) uses.set(t.size, (uses.get(t.size) ?? 0) + t.n);
    const middle = [...uses].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
    const above = [...uses.keys()].filter((s) => s >= middle).sort((a, b) => a - b);
    const below = [...uses.keys()].filter((s) => s <= middle).sort((a, b) => b - a);
    const sizeName = (s: number) =>
      (s >= middle ? UP[above.indexOf(s)] : DOWN[below.indexOf(s)]) ?? String(s).replace('.', '_');
    const named: TextToken[] = [];
    for (const { role, top: _top, from, ...t } of mine) {
      const base = `${group}/${sizeName(t.size)}`;
      let name = base;
      const first = named.find((x) => x.name === base);
      if (first) {
        if (t.family !== first.family) name += `-${slug(t.family).slice(0, 14)}`;
        if (weightName(t.style) !== weightName(first.style)) name += `-${weightName(t.style)}`;
        if (t.lh !== first.lh && taken.has(name)) name += (t.lh ?? 0) < (first.lh ?? 0) ? '-tight' : '-loose';
      }
      name = name.slice(0, 40);
      const stem = name.slice(0, 37);
      for (let i = 2; taken.has(name); i++) name = `${stem}-${i}`;
      taken.add(name);
      named.push({ name, ...t, ...(from?.length ? { from } : {}), use: role });
    }
    out.push(...named.sort((a, b) => b.size - a.size || b.n - a.n));
  }
  return out;
}

/** A text style that was in the file before keeps its name: counts shift from run to run, the style does not. */
export function keepNames(now: TextToken[], before: TextToken[]): TextToken[] {
  const key = (t: TextToken) => [t.family, t.style, t.size, t.lh, t.ls].join('|');
  const old = new Map(before.map((t) => [key(t), t.name]));
  const taken = new Set(now.flatMap((t) => old.get(key(t)) ?? []));
  return now.map((t) => {
    const was = old.get(key(t));
    if (was) return { ...t, name: was };
    let name = t.name;
    for (let i = 2; taken.has(name); i++) name = `${t.name.slice(0, 37)}-${i}`;
    taken.add(name);
    return { ...t, name };
  });
}
