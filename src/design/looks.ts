import { hslOf, hueFamily, rgbOf } from './colors.js';
import { luminance } from './contrast.js';
import type { UiEl, UiKind } from './kit-types.js';

/** Which elements are one variant, and what variants and sizes are called. */

/** A colour difference nobody sees: this much per channel. */
const SAME_COLOR = 6;
const SAME_PX = 2;

const closeColor = (a: string | null | undefined, b: string | null | undefined) => {
  if (!a || !b) return (a ?? null) === (b ?? null);
  const [p, q] = [rgbOf(a), rgbOf(b)];
  return p.every((v, i) => Math.abs(v - q[i]!) <= SAME_COLOR);
};
const textOf = (el: UiEl) => el.style.textColors?.[0] ?? el.style.fg;
const isPill = (el: UiEl) => el.style.radius >= 9999 || el.style.radius * 2 >= el.box.h;

/** The same look: near-copies (up to 2 px, colours nobody can tell apart) join instead of becoming variants. */
export function sameLook(a: UiEl, b: UiEl): boolean {
  const [p, q] = [a.style, b.style];
  const boxed = p.bg !== null || p.borderW > 0;
  return (
    closeColor(p.bg, q.bg) &&
    closeColor(textOf(a), textOf(b)) &&
    p.borderW === q.borderW &&
    (p.borderW === 0 || closeColor(p.border, q.border)) &&
    p.underline === q.underline &&
    (!boxed || (isPill(a) && isPill(b)) || Math.abs(p.radius - q.radius) <= SAME_PX)
  );
}

export interface Group<T> {
  items: T[];
}
/** Groups like items, most used first. The most used one of a group stands for it. */
export function cluster<T>(items: T[], same: (a: T, b: T) => boolean): Array<Group<T>> {
  const exact: T[][] = [];
  for (const i of items) (exact.find((g) => same(g[0]!, i)) ?? exact[exact.push([]) - 1]!).push(i);
  return exact.sort((a, b) => b.length - a.length).map((g) => ({ items: g }));
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export function colorName(hex: string): string {
  const { h, s, l } = hslOf(hex);
  if (l > 0.96) return 'White';
  if (l < 0.06) return 'Black';
  if (s < 0.15) return 'Grey';
  return cap(hueFamily(h));
}

const EMPHASIS = { high: 'Primary', medium: 'Secondary', low: 'Tertiary', none: 'Text' } as const;
/** What the variant is for, before anything that tells two of them apart. */
function roleOf(kind: UiKind, el: UiEl): string {
  const { traits: t, flags: f } = el;
  if (kind === 'checkbox' || kind === 'radio' || kind === 'switch') return f.checked ? 'On' : 'Off';
  if (kind === 'tab') return f.selected || f.current ? 'Selected' : 'Default';
  if (kind === 'nav-item' || kind === 'menu-item') return f.current || f.selected ? 'Current' : 'Default';
  if (kind === 'button' || kind === 'menu-toggle')
    return t?.destructive ? 'Destructive' : EMPHASIS[t?.emphasis ?? (el.style.bg ? 'medium' : 'none')];
  if (kind === 'badge' || kind === 'tag') return el.style.bg ? colorName(el.style.bg) : 'Plain';
  return 'Default';
}

/** Elements of these kinds are never one look when their role differs. */
export const sameRole = (kind: UiKind) => (a: UiEl, b: UiEl) =>
  roleOf(kind, a) === roleOf(kind, b) && sameLook(a, b);

/**
 * One name per look: its role, and what sets it apart from the others with that role. Most used first, so the plain
 * name goes to the look people see most.
 */
export function nameLooks(kind: UiKind, looks: UiEl[]): string[] {
  const taken = new Set<string>();
  return looks.map((el) => {
    const role = roleOf(kind, el);
    const st = el.style;
    const onDark = !st.bg && !!st.backdrop && st.backdrop !== 'image' && luminance(st.backdrop) < 0.2;
    const tries = [
      role,
      ...(onDark ? [`${role} on dark`] : []),
      ...(!st.bg && st.borderW > 0 ? [`${role} outline`] : []),
      `${role} ${colorName(st.bg ?? textOf(el))}`,
      ...(isPill(el) && (st.bg || st.borderW) ? [`${role} pill`] : []),
    ].map((n) => (role === 'Default' && n !== role ? cap(n.replace(/^Default /, '')) : n));
    let name = tries.find((n) => !taken.has(n));
    for (let i = 2; !name; i++) if (!taken.has(`${role} ${i}`)) name = `${role} ${i}`;
    taken.add(name);
    return name;
  });
}

const BIGGER = ['Large', 'X-Large', '2X-Large'];
const SMALLER = ['Small', 'X-Small', '2X-Small'];
/** Names for heights: the most used one is Medium. `heights` is most used first. */
export function nameSizes(heights: number[]): string[] {
  const middle = heights[0]!;
  const up = heights.filter((h) => h > middle).sort((a, b) => a - b);
  const down = heights.filter((h) => h < middle).sort((a, b) => b - a);
  return heights.map((h) =>
    h === middle
      ? 'Medium'
      : ((h > middle ? BIGGER[up.indexOf(h)] : SMALLER[down.indexOf(h)]) ?? `${Math.round(h)}px`),
  );
}
export const sameSize = (a: UiEl, b: UiEl) =>
  Math.abs(a.box.h - b.box.h) <= SAME_PX && Math.abs(a.style.size - b.style.size) <= 0.5;
