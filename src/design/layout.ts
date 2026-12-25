import type { FramePart, Part, Size, Source, UiNode } from './kit-types.js';

/**
 * Turns the measured layers of an element into Auto Layout: rows and columns with one gap, padding and alignment each.
 * Everything is worked out from where the layers are, so it does not matter how the page's CSS put them there.
 */
export interface LayoutCx {
  /** The captured frame the layers were measured on: pictures and icons are taken from there. */
  frameId: string;
  /** What stands for another element inside this one: an instance, or its layers when it is no component. */
  inside(e: number, box: UiNode['b']): Part | null;
}

type Axis = 'x' | 'y';
interface Item {
  x: number;
  y: number;
  w: number;
  h: number;
  part: Part;
}
type Area = Pick<Item, 'x' | 'y' | 'w' | 'h'>;

const lo = (i: Area, a: Axis) => i[a];
const len = (i: Area, a: Axis) => (a === 'x' ? i.w : i.h);
const hi = (i: Area, a: Axis) => lo(i, a) + len(i, a);
const other = (a: Axis): Axis => (a === 'x' ? 'y' : 'x');
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const px = (v: number) => Math.max(0, Math.round(v));
/** Browsers lay out in fractions: positions this close are the same. */
const SAME = 2;

const bounds = (list: Area[]): Area => {
  const x = Math.min(...list.map((i) => i.x));
  const y = Math.min(...list.map((i) => i.y));
  return {
    x,
    y,
    w: Math.max(...list.map((i) => hi(i, 'x'))) - x,
    h: Math.max(...list.map((i) => hi(i, 'y'))) - y,
  };
};

export const sourceOf = (frameId: string, b: UiNode['b']): Source => [frameId, ...b];

/** Layers side by side along an axis; the ones that share a stretch of it stay together. */
function cut(items: Item[], a: Axis): Item[][] {
  const out: Item[][] = [];
  let end = -Infinity;
  for (const i of [...items].sort((p, q) => lo(p, a) - lo(q, a))) {
    if (lo(i, a) >= end - 1) out.push([i]);
    else out.at(-1)!.push(i);
    end = Math.max(end, hi(i, a));
  }
  return out;
}

const overlap = (a: Area, b: Area) =>
  Math.min(hi(a, 'x'), hi(b, 'x')) - Math.max(a.x, b.x) > SAME &&
  Math.min(hi(a, 'y'), hi(b, 'y')) - Math.max(a.y, b.y) > SAME;
const holds = (a: Area, b: Area) =>
  a.x <= b.x + SAME &&
  a.y <= b.y + SAME &&
  hi(a, 'x') >= hi(b, 'x') - SAME &&
  hi(a, 'y') >= hi(b, 'y') - SAME;

/** Layers that lie over others leave the flow: a picture behind the content, or a badge on top of it. */
function overlays(items: Item[], area: Area): { flow: Item[]; behind: Item[]; above: Item[] } {
  const behind: Item[] = [];
  const above: Item[] = [];
  let flow = items;
  for (const [n, a] of items.entries())
    for (const b of items.slice(n + 1)) {
      if (!flow.includes(a) || !flow.includes(b) || flow.length < 2 || !overlap(a, b)) continue;
      const back = holds(a, b) && a.w * a.h >= area.w * area.h * 0.5;
      const out = back ? a : b;
      (back ? behind : above).push(out);
      flow = flow.filter((i) => i !== out);
    }
  return { flow, behind, above };
}

/** True when the layer needs a width from outside: something in it fills or is pushed to the edges. */
const needsWidth = (p: Part): boolean =>
  p.p === 'frame' &&
  (p.justify === 'SPACE_BETWEEN' ||
    p.kids.some((k) => !k.at && (k.w === 'fill' || (p.dir === 'V' && needsWidth(k) && k.w === 'hug'))));

const isPainted = (p: Part) => p.p === 'frame' && !!(p.fill || p.stroke || p.shadow);

/** How wide a layer is inside its row or column. */
function widthIn(i: Item, room: number, dir: 'H' | 'V', mates: Item[]): Size {
  const p = i.part;
  const full = i.w >= room * 0.92;
  if (p.p === 'text') {
    if (dir === 'V' && full && (p.w === 'fill' || p.al)) return 'fill';
    return p.w === 'fill' ? px(i.w) + 1 : 'hug';
  }
  if (p.p === 'icon' || p.p === 'check' || p.p === 'dot' || p.p === 'chevron') return px(i.w);
  if (dir === 'V' && full) return 'fill';
  if (dir === 'H' && mates.length > 1) {
    const even = mates.every((m) => Math.abs(m.w - i.w) <= SAME);
    if (even && mates.reduce((n, m) => n + m.w, 0) >= room * 0.8) return 'fill';
  }
  if (p.w === 'hug' && !needsWidth(p)) return 'hug';
  return px(i.w);
}

interface Shape {
  dir: 'H' | 'V';
  gap: number;
  align: FramePart['align'];
  justify: FramePart['justify'];
  items: Item[];
}

const plain = (name: string): FramePart => ({
  p: 'frame',
  name,
  dir: 'V',
  gap: 0,
  pad: [0, 0, 0, 0],
  align: 'MIN',
  justify: 'MIN',
  w: 'hug',
  h: 'hug',
  kids: [],
});

/** A frame around some neighbours, without padding. */
function group(items: Item[]): Item {
  if (items.length === 1) return items[0]!;
  const area = bounds(items);
  return { ...area, part: fit(plain(''), items, area) };
}

/** One direction with one gap. Different gaps become groups: what is closer together belongs together. */
function arrange(items: Item[], area: Area): Shape {
  const rows = cut(items, 'y');
  const cols = cut(items, 'x');
  const a: Axis = rows.length > 1 || cols.length === 1 ? 'y' : 'x';
  let line = (a === 'y' ? rows : cols).map(group);
  const gaps = () => line.slice(1).map((i, n) => lo(i, a) - hi(line[n]!, a));
  const max = Math.max(0, ...gaps());
  if (gaps().some((g) => max - g > SAME)) {
    const parts: Item[][] = [[line[0]!]];
    gaps().forEach((g, n) =>
      max - g > SAME ? parts.at(-1)!.push(line[n + 1]!) : parts.push([line[n + 1]!]),
    );
    line = parts.map(group);
  }
  const c = other(a);
  const off = (f: (i: Item) => number) => {
    const at = line.map(f);
    return at.reduce((n, v) => n + Math.abs(v - median(at)), 0);
  };
  const [start, mid, end] = [
    off((i) => lo(i, c)),
    off((i) => lo(i, c) + len(i, c) / 2),
    off((i) => hi(i, c)),
  ];
  const least = Math.min(start, mid, end);
  const slack = SAME * line.length;
  const before = lo(bounds(line), a) - lo(area, a);
  const after = hi(area, a) - hi(bounds(line), a);
  const crossBefore = Math.min(...line.map((i) => lo(i, c))) - lo(area, c);
  const crossAfter = hi(area, c) - Math.max(...line.map((i) => hi(i, c)));
  const centred = Math.abs(crossBefore - crossAfter) <= SAME && mid <= least + slack;
  return {
    dir: a === 'y' ? 'V' : 'H',
    gap: px(median(gaps())),
    align:
      a === 'x' && mid <= least + slack
        ? 'CENTER'
        : start <= least + slack && !(centred && crossBefore > SAME && start > SAME)
          ? line.length === 1 && centred && crossBefore > SAME
            ? 'CENTER'
            : 'MIN'
          : mid <= end
            ? 'CENTER'
            : 'MAX',
    justify:
      a === 'x' && line.length > 1 && max > (line.length === 2 ? 40 : 96) && Math.abs(before - after) <= SAME
        ? 'SPACE_BETWEEN'
        : a === 'x' && Math.abs(before - after) <= SAME && before > SAME
          ? 'CENTER'
          : a === 'x' && before > after + SAME && before > 64
            ? 'MAX'
            : 'MIN',
    items: line,
  };
}

/** Border widths as top, right, bottom, left. */
export const sides = (sw: FramePart['sw']): FramePart['pad'] =>
  Array.isArray(sw) ? sw : [sw ?? 0, sw ?? 0, sw ?? 0, sw ?? 0];

/** A layer that starts further in than the others of its column keeps that room as padding of its own. */
function indent(i: Item, dx: number): Item {
  if (dx <= SAME || i.part.p !== 'text') return i;
  const frame: FramePart = { ...plain(i.part.name), pad: [0, 0, 0, px(dx)], kids: [i.part] };
  return { ...i, x: i.x - dx, w: i.w + dx, part: frame };
}

/** Fills a frame with its layers. `area` is the frame's own box. */
export function fit(frame: FramePart, items: Item[], area: Area, fixed = false): FramePart {
  if (!items.length) return { ...frame, w: px(area.w), h: px(area.h) };
  const { flow, behind, above } = overlays(items, area);
  const shape = arrange(flow, area);
  const all = bounds(shape.items);
  if (shape.dir === 'V' && shape.align === 'MIN')
    shape.items = shape.items.map((i) => indent(i, i.x - all.x));
  let [top, right, bottom, left] = [
    px(all.y - area.y),
    px(hi(area, 'x') - hi(all, 'x')),
    px(hi(area, 'y') - hi(all, 'y')),
    px(all.x - area.x),
  ];
  // Content that does not reach the other side: the room there is not padding.
  const loose = fixed || left > 64 || right > left + SAME;
  if (shape.dir === 'V' ? shape.align === 'CENTER' : shape.justify === 'CENTER')
    left = right = loose ? Math.min(left, right, 64) : Math.min(left, right);
  else if (shape.justify === 'MAX' || (shape.dir === 'V' && shape.align === 'MAX'))
    left = Math.min(left, right);
  else if (right > left + SAME) right = left;
  const tall = bottom > Math.max(96, top * 2);
  if (tall) bottom = top;
  const edge = sides(frame.stroke ? frame.sw : 0);
  [top, right, bottom, left] = [top, right, bottom, left].map((v, n) =>
    v - edge[n]! > 1 ? v - edge[n]! : 0,
  ) as FramePart['pad'];
  const room = area.w - left - right - edge[1] - edge[3];
  const kids = shape.items.map((i) => {
    const w = widthIn(i, room, shape.dir, shape.items);
    return nameless({ ...i.part, w } as Part);
  });
  const place = (i: Item): Part =>
    nameless({
      ...i.part,
      w: i.part.p === 'text' ? 'hug' : px(i.w),
      at: [Math.round(i.x - area.x), Math.round(i.y - area.y)],
    } as Part);
  const out: FramePart = {
    ...frame,
    dir: shape.dir,
    gap: shape.items.length > 1 && shape.justify !== 'SPACE_BETWEEN' ? shape.gap : 0,
    pad: [top, right, bottom, left],
    align: shape.align,
    justify: shape.justify,
    h: tall ? px(area.h) : 'hug',
    kids: [...behind.map(place), ...kids, ...above.map(place)],
  };
  const own = hi(all, 'x') - all.x + left + right + edge[1] + edge[3];
  // A frame that is wider than its content, or whose content fills it, has a width of its own.
  out.w = needsWidth(out) || Math.abs(own - area.w) > SAME ? px(area.w) : 'hug';
  return out;
}

const isAction = (p: Part): boolean =>
  (p.p === 'use' && /^(button|icon-button|link)/.test(p.set)) || (p.p === 'frame' && p.name === 'Actions');
/** A name for a group the page has no word for, from what is in it. */
function nameless(p: Part): Part {
  if (p.p !== 'frame' || p.name) return p;
  const kids = p.kids;
  const name = kids.every(isAction)
    ? 'Actions'
    : kids.every((k) => k.p === 'text')
      ? 'Text'
      : kids.every((k) => k.p === 'image')
        ? 'Pictures'
        : kids.every((k) => k.p === 'icon')
          ? 'Icons'
          : 'Content';
  return { ...p, name };
}

const FRAME_NAMES: Record<string, string> = {
  nav: 'Navigation',
  list: 'Items',
  item: 'Item',
  row: 'Row',
  cell: 'Cell',
  form: 'Fields',
  header: 'Top',
  footer: 'Bottom',
  logo: 'Logo',
};
const TEXT_NAMES: Record<string, string> = {
  heading: 'Title',
  body: 'Body',
  label: 'Label',
  caption: 'Caption',
  field: 'Value',
  logo: 'Logo',
};

function itemOf(n: UiNode, cx: LayoutCx): Item | null {
  const [x, y, w, h] = n.b;
  const at = { x, y, w, h };
  const size = { w: px(w) as Size, h: px(h) as Size };
  switch (n.t) {
    case 'text':
      return {
        ...at,
        part: {
          p: 'text',
          name: TEXT_NAMES[n.h ?? ''] ?? 'Text',
          s: n.s ?? '',
          f: n.f ?? [16, 400, 24, 'Inter'],
          c: n.c ?? '#000000',
          ...(n.al ? { al: n.al } : {}),
          ...(n.u ? { u: true as const } : {}),
          w: (n.n ?? 1) > 1 ? 'fill' : 'hug',
          h: 'hug',
        },
      };
    case 'icon':
    case 'image':
      return {
        ...at,
        part: {
          p: n.t,
          name: n.h === 'logo' ? 'Logo' : n.t === 'icon' ? 'Icon' : 'Media',
          src: sourceOf(cx.frameId, n.b),
          ...(n.c ? { c: n.c } : {}),
          ...(n.r ? { r: n.r } : {}),
          ...size,
        },
      };
    case 'line':
      return {
        ...at,
        part: {
          p: 'line',
          name: 'Divider',
          c: n.c ?? '#000000',
          w: Math.max(1, px(w)),
          h: Math.max(1, px(h)),
        },
      };
    case 'mark':
      return { ...at, part: { p: 'chevron', name: 'Trailing icon', c: n.c ?? '#000000', ...size } };
    case 'ref': {
      const part = cx.inside(n.e ?? -1, n.b);
      return part ? { ...at, part } : null;
    }
    case 'box':
      return frameItem(n, '', cx);
  }
}

export function paintOf(n: UiNode): Pick<FramePart, 'fill' | 'stroke' | 'sw' | 'r' | 'shadow'> {
  return {
    ...(n.bg ? { fill: n.bg } : {}),
    ...(n.bd && n.bw ? { stroke: n.bd, sw: n.bw } : {}),
    ...(n.r ? { r: n.r } : {}),
    ...(n.sh?.length ? { shadow: n.sh } : {}),
  };
}

function frameItem(n: UiNode, name: string, cx: LayoutCx): Item | null {
  const items = (n.k ?? []).flatMap((k) => itemOf(k, cx) ?? []);
  const paint = paintOf(n);
  const painted = !!(paint.fill || paint.stroke || paint.shadow);
  if (!items.length && !painted) return null;
  // The room around the layers of an unpainted wrapper cannot be seen: it is part of the gaps outside it.
  if (!painted && items.length === 1) return items[0]!;
  const [x, y, w, h] = n.b;
  const area = painted ? { x, y, w, h } : bounds(items);
  const base: FramePart = {
    ...plain(name || (FRAME_NAMES[n.h ?? ''] ?? (items.length ? '' : 'Shape'))),
    ...paint,
  };
  const part = fit(base, items, area);
  // Browsers share out table borders in halves of a pixel, which add up from row to row: a row has its height.
  return { ...area, part: n.h === 'row' ? { ...part, h: px(h), align: 'CENTER' } : part };
}

/** The Auto Layout of a whole element. Its own box and paint are the component's. */
export function layoutOf(tree: UiNode, name: string, cx: LayoutCx, wide: boolean): FramePart {
  const items = (tree.k ?? []).flatMap((k) => itemOf(k, cx) ?? []);
  const [x, y, w, h] = tree.b;
  const out = fit({ ...plain(name), ...paintOf(tree) }, items, { x, y, w, h }, wide);
  return wide && out.w === 'hug' ? { ...out, w: px(w) } : out;
}

/** Every text of an element in reading order, with the ones of the elements inside it. */
export function wordsOf(tree: UiNode, treeAt: (e: number) => UiNode | undefined): string[] {
  const out: Array<{ x: number; y: number; s: string }> = [];
  const walk = (n: UiNode) => {
    if (n.t === 'text') out.push({ x: n.b[0], y: n.b[1], s: n.s ?? '' });
    if (n.t === 'ref') {
      const t = treeAt(n.e ?? -1);
      if (t) walk(t);
    }
    n.k?.forEach(walk);
  };
  walk(tree);
  return out.sort((a, b) => a.y - b.y || a.x - b.x).map((t) => t.s);
}

export { isPainted };
