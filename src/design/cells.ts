import type { FramePart, Part, PicturePart, Source, UiEl, UiKind, UiNode, UiStyle } from './kit-types.js';
import { luminance } from './contrast.js';
import { paintOf, sides, sourceOf } from './layout.js';

/** Draws the small components (buttons, links, fields, tags…) from what was measured: one row of icon, label, icon. */

export interface Measured {
  el: UiEl;
  frameId: string;
}
type Leaf = UiNode & { t: 'text' | 'icon' | 'mark' };

/** Texts and icons of an element, left to right. A small painted box inside it (a dot, a count) is not one of them. */
function leavesOf(tree: UiNode | undefined): Leaf[] {
  const out: Leaf[] = [];
  const walk = (n: UiNode) => {
    if (n.t === 'text' || n.t === 'icon' || n.t === 'mark') out.push(n as Leaf);
    n.k?.forEach(walk);
  };
  if (tree) walk(tree);
  return out;
}

export interface Row {
  label: Leaf | null;
  lead: Leaf | null;
  trail: Leaf | null;
}
export function rowOf(tree: UiNode | undefined): Row {
  const leaves = leavesOf(tree);
  const label =
    leaves.filter((n) => n.t === 'text').sort((a, b) => (b.s?.length ?? 0) - (a.s?.length ?? 0))[0] ?? null;
  const icons = leaves.filter((n) => n.t !== 'text').sort((a, b) => a.b[0] - b.b[0]);
  const mid = (n: UiNode) => n.b[0] + n.b[2] / 2;
  if (!label) return { label, lead: icons[0] ?? null, trail: null };
  return {
    label,
    lead: icons.find((i) => mid(i) < label.b[0] + 1) ?? null,
    trail: icons.findLast((i) => mid(i) > label.b[0] + label.b[2] - 1) ?? null,
  };
}
export const iconAt = (m: Measured, n: Leaf | null): Source | null =>
  n?.t === 'icon' ? sourceOf(m.frameId, n.b) : null;

/** Size and spacing, taken from one measured element. */
export interface Dims {
  w: number;
  h: number;
  gap: number;
  left: number;
  right: number;
  /** The content starts at the left and leaves the rest of the width empty: an item of a list, not a button. */
  start: boolean;
  font: NonNullable<UiNode['f']>;
  icon: number;
}
const round = (v: number) => Math.max(0, Math.round(v));
export function dimsOf(m: Measured): Dims {
  const { el } = m;
  const { label, lead, trail } = rowOf(el.tree);
  const [x, , w] = el.tree?.b ?? [el.box.x, el.box.y, el.box.w, el.box.h];
  const all = [lead, label, trail].filter((n) => n !== null);
  const first = all[0]?.b;
  const last = all.at(-1)?.b;
  const icon = lead ?? trail;
  const gap =
    label && lead
      ? label.b[0] - lead.b[0] - lead.b[2]
      : label && trail
        ? trail.b[0] - label.b[0] - label.b[2]
        : 8;
  return {
    w: round(w),
    h: round(el.tree?.b[3] ?? el.box.h),
    // More than this between a label and an icon is room, not a gap.
    gap: gap > 0 && gap <= 24 ? round(gap) : 8,
    left: first ? Math.min(round(first[0] - x), 64) : el.style.padX,
    right: last ? Math.min(round(x + w - last[0] - last[2]), 64) : el.style.padX,
    start: !!first && !!last && x + w - last[0] - last[2] > first[0] - x + 8,
    font: label?.f ?? [
      el.style.size,
      el.style.weight,
      Math.round(el.style.size * 1.4),
      el.style.family || 'Inter',
    ],
    icon: icon ? round(Math.max(icon.b[2], icon.b[3])) : 16,
  };
}

/** Colours, border and corners: what the site shows, and what its CSS changes in a state. */
export type Look = UiStyle & { text: string; fill?: string; stroke?: string; sw?: FramePart['sw'] };
export function lookOf(m: Measured, change: Partial<UiStyle> = {}): Look {
  const { el } = m;
  const base = el.tree ? paintOf(el.tree) : {};
  const label = rowOf(el.tree).label;
  const style = { ...el.style, ...change };
  const fill = 'bg' in change ? (change.bg ?? undefined) : (base.fill ?? el.style.bg ?? undefined);
  const border = 'border' in change ? change.border : (base.stroke ?? el.style.border);
  const sw = 'borderW' in change ? change.borderW : (base.sw ?? el.style.borderW);
  return {
    ...style,
    text: change.fg ?? label?.c ?? el.style.textColors?.[0] ?? el.style.fg,
    ...(fill ? { fill } : {}),
    ...(border && sw ? { stroke: border, sw } : {}),
  };
}

const EMPTY: Pick<FramePart, 'p' | 'dir' | 'align' | 'justify'> = {
  p: 'frame',
  dir: 'H',
  align: 'CENTER',
  justify: 'CENTER',
};
function boxOf(look: Look, name: string): FramePart {
  const [color, ringWidth, auto] = look.outline?.split(' ') ?? [];
  // The browser's own ring is dark and light: the half that shows here is drawn.
  const dark = look.backdrop && look.backdrop !== 'image' && luminance(look.backdrop) < 0.3;
  const ringColor = auto && dark ? '#ffffff' : color;
  return {
    ...EMPTY,
    name,
    gap: 0,
    pad: [0, 0, 0, 0],
    w: 'hug',
    h: 'hug',
    kids: [],
    ...(look.fill ? { fill: look.fill } : {}),
    ...(look.stroke ? { stroke: look.stroke, sw: look.sw! } : {}),
    ...(look.radius && (look.fill || look.stroke || ringColor) ? { r: look.radius } : {}),
    ...(look.opacity < 1 ? { opacity: look.opacity } : {}),
    ...(ringColor && /^#[0-9a-f]{6}$/i.test(ringColor)
      ? { ring: { c: ringColor.toLowerCase(), w: Math.max(1, Number(ringWidth) || 2) } }
      : {}),
  };
}

export interface CellInput {
  kind: UiKind;
  name: string;
  dims: Dims;
  look: Look;
  label: string;
  lead: Source | null;
  trail: Source | null;
  /** Which icons most of these elements have: the others keep them switched off. */
  shows: { lead: boolean; trail: boolean };
  /** The arrow of a select that the browser draws. */
  arrow?: boolean;
  on?: boolean;
}

const FIELDS: UiKind[] = ['input', 'select', 'textarea'];
/** One variant of a small component. */
export function cellOf(i: CellInput): FramePart {
  const { look, kind } = i;
  const [, br, , bl] = sides(look.stroke ? look.sw : 0);
  const left = Math.max(0, i.dims.left - bl);
  const dims = { ...i.dims, left, right: i.dims.start ? left : Math.max(0, i.dims.right - br) };
  const box = boxOf(look, i.name);
  const icon = (name: string, src: Source, prop: string, shown: boolean): PicturePart => ({
    p: 'icon',
    name,
    src,
    w: dims.icon,
    h: dims.icon,
    prop,
    ...(shown ? {} : { off: true as const }),
    ...(look.text ? { c: look.text } : {}),
  });
  if (kind === 'checkbox' || kind === 'radio') {
    const mark = Math.round(dims.h * (kind === 'radio' ? 0.5 : 0.7));
    const c = kind === 'radio' ? (look.stroke ?? '#000000') : '#ffffff';
    return {
      ...box,
      w: dims.w,
      h: dims.h,
      kids: i.on
        ? [
            {
              p: kind === 'radio' ? 'dot' : 'check',
              name: kind === 'radio' ? 'Dot' : 'Check mark',
              c,
              w: mark,
              h: mark,
            },
          ]
        : [],
    };
  }
  if (!i.label && i.lead)
    return {
      ...box,
      w: dims.w,
      h: dims.h,
      kids: [icon('Icon', i.lead, 'Icon', true)],
    };
  const field = FIELDS.includes(kind);
  const [, , lh] = dims.font;
  const label: Part = {
    p: 'text',
    name: field ? 'Value' : 'Label',
    s: i.label || i.name,
    f: dims.font,
    c: look.text,
    w: field ? 'fill' : 'hug',
    h: 'hug',
    prop: field ? 'Value' : 'Label',
    ...(look.underline ? { u: true as const } : {}),
  };
  const tall = kind === 'textarea';
  // A text link is as high as its line. Everything else has the height of the site, with its content in the middle.
  const bare = !look.fill && !look.stroke && dims.h <= lh + 2;
  const [bt, , bb] = sides(look.stroke ? look.sw : 0);
  const room = bare ? 0 : Math.max(0, Math.floor((dims.h - lh - bt - bb) / 2));
  return {
    ...box,
    gap: dims.gap,
    pad: tall ? [dims.left, dims.right, dims.left, dims.left] : [room, dims.right, room, dims.left],
    align: tall ? 'MIN' : 'CENTER',
    justify: field || dims.start ? 'MIN' : 'CENTER',
    w: field ? dims.w : 'hug',
    h: bare ? 'hug' : Math.max(dims.h, lh),
    kids: [
      ...(i.lead ? [icon('Leading icon', i.lead, 'Leading icon', i.shows.lead)] : []),
      label,
      ...(i.trail
        ? [icon('Trailing icon', i.trail, 'Trailing icon', i.shows.trail)]
        : i.arrow
          ? [{ p: 'chevron' as const, name: 'Trailing icon', c: look.text, w: 16, h: 16 }]
          : []),
    ],
  };
}
