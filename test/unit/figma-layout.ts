import type { N } from './figma-mock.js';

/** Auto Layout for the mock: enough of Figma's rules to tell where every layer of a component ends up. */
export type Measure = (chars: string, size: number, weight: number) => number;

type Axis = 'x' | 'y';
const auto = (n: N | null): boolean => !!n && !!n.layoutMode && n.layoutMode !== 'NONE';
const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const flow = (n: N) => n.children.filter((c) => c.visible !== false && c.layoutPositioning !== 'ABSOLUTE');
const along = (n: N): Axis => (n.layoutMode === 'HORIZONTAL' ? 'x' : 'y');
const border = (n: N, side: string) =>
  n.strokesIncludedInLayout && Array.isArray(n.strokes) && n.strokes.length
    ? num(n[`stroke${side}Weight`] ?? n.strokeWeight)
    : 0;
const pads = (n: N, a: Axis) =>
  (a === 'x' ? ['Left', 'Right'] : ['Top', 'Bottom']).map((s) => num(n[`padding${s}`]) + border(n, s));
const sizeOf = (n: N, a: Axis) => (a === 'x' ? n.width : n.height);
const modeOf = (n: N, a: Axis) => (a === 'x' ? n.layoutSizingHorizontal : n.layoutSizingVertical);

const lineHeight = (n: N) => {
  const lh = n.lineHeight as { unit?: string; value?: number } | undefined;
  return lh?.unit === 'PIXELS' ? lh.value! : Math.round(num(n.fontSize) * 1.2);
};
const textWidth = (n: N, measure: Measure) => {
  const style = (n.fontName as { style?: string } | undefined)?.style ?? '';
  const weight = /semi/i.test(style) ? 600 : /bold/i.test(style) ? 700 : /medium/i.test(style) ? 500 : 400;
  return measure(n.characters, num(n.fontSize), weight);
};

export function layout(root: N, measure: Measure): void {
  const limit = (n: N, a: Axis, v: number) => {
    if (a === 'y') return v;
    const [min, max] = [n.minWidth, n.maxWidth];
    return Math.min(typeof max === 'number' ? max : Infinity, Math.max(num(min), v));
  };
  /** Size of a layer from what is in it. */
  const natural = (n: N, a: Axis): number => {
    if (n.type === 'TEXT') {
      if (a === 'x') return n.textAutoResize === 'WIDTH_AND_HEIGHT' ? textWidth(n, measure) : n.width;
      if (n.textAutoResize === 'NONE' || !n.textAutoResize) return n.height;
      const lines =
        n.textAutoResize === 'HEIGHT' ? Math.ceil(textWidth(n, measure) / Math.max(1, n.width + 0.5)) : 1;
      return Math.max(1, lines) * lineHeight(n);
    }
    if (!auto(n) || modeOf(n, a) !== 'HUG') return sizeOf(n, a);
    const kids = flow(n).map((c) => natural(c, a));
    const [before, after] = pads(n, a);
    const inner =
      along(n) === a
        ? kids.reduce((s, v) => s + v, 0) + num(n.itemSpacing) * Math.max(0, kids.length - 1)
        : Math.max(0, ...kids);
    return limit(n, a, inner + before! + after!);
  };
  const assign = (n: N, a: Axis, v: number) => {
    if (a === 'x') n.width = v;
    else n.height = v;
    if (!auto(n)) {
      for (const c of n.children) assign(c, a, natural(c, a));
      return;
    }
    const kids = flow(n);
    const [before, after] = pads(n, a);
    const room = v - before! - after!;
    const fills = kids.filter((c) => modeOf(c, a) === 'FILL');
    if (along(n) === a) {
      const fixed = kids.filter((c) => !fills.includes(c)).reduce((s, c) => s + natural(c, a), 0);
      const share = (room - fixed - num(n.itemSpacing) * Math.max(0, kids.length - 1)) / fills.length;
      for (const c of kids) assign(c, a, limit(c, a, fills.includes(c) ? Math.max(1, share) : natural(c, a)));
    } else
      for (const c of kids) assign(c, a, limit(c, a, fills.includes(c) ? Math.max(1, room) : natural(c, a)));
    for (const c of n.children.filter((k) => !kids.includes(k))) assign(c, a, natural(c, a));
  };
  const place = (n: N) => {
    if (auto(n)) {
      const a = along(n);
      const kids = flow(n);
      for (const axis of ['x', 'y'] as const) {
        const [before, after] = pads(n, axis);
        const room = sizeOf(n, axis) - before! - after!;
        if (axis !== a)
          for (const c of kids) {
            const free = room - sizeOf(c, axis);
            const how = n.counterAxisAlignItems;
            c[axis] = before! + (how === 'CENTER' ? free / 2 : how === 'MAX' ? free : 0);
          }
        else {
          const used = kids.reduce((s, c) => s + sizeOf(c, axis), 0);
          let gap = num(n.itemSpacing);
          const free = room - used - gap * Math.max(0, kids.length - 1);
          const how = n.primaryAxisAlignItems;
          let at = before! + (how === 'CENTER' ? free / 2 : how === 'MAX' ? free : 0);
          if (how === 'SPACE_BETWEEN' && kids.length > 1) gap = (room - used) / (kids.length - 1);
          for (const c of kids) {
            c[axis] = at;
            at += sizeOf(c, axis) + gap;
          }
        }
      }
    }
    n.children.forEach(place);
  };
  assign(root, 'x', natural(root, 'x'));
  assign(root, 'y', natural(root, 'y'));
  place(root);
}

/** The outermost layer whose layout a layer takes part in. */
export function layoutRoot(n: N): N {
  let root = n;
  for (let p = n.parent; p && p.type !== 'PAGE' && p.type !== 'DOCUMENT'; p = p.parent) if (auto(p)) root = p;
  return root;
}
