import type { KitSet, KitVariant } from './kit-types.js';

/**
 * Where every variant of a component set goes, worked out in Node so the Figma script only places layers.
 * Same shape as the iOS 15 UI kit: states across, one row per combination of the other properties,
 * light rows before dark rows, one band behind each row.
 */
export const LABEL_W = 150; // row labels sit left of the bands
export const PAD = 16; // inside a band, around the cells
export const GAP = 16; // between columns
export const ROW_GAP = 8; // between bands
export const HEAD_H = 40; // column labels above the first band
export const DIVIDER_H = 48; // a group divider above its rows

export interface KitGrid {
  groups: Array<{ title: string; y: number }>;
  rows: Array<{ key: string; label: string; surface: 'Light' | 'Dark'; y: number; h: number }>;
  cols: Array<{ label: string; x: number; w: number }>;
  cells: Array<{ variant: string; x: number; y: number; w: number; h: number }>;
  band: { x: number; w: number };
  size: { w: number; h: number };
}

const STATE_ORDER = ['Default', 'Hover', 'Focus', 'Pressed', 'Disabled', 'Current'];
const ORDERS: Record<string, string[]> = {
  Type: ['Primary', 'Secondary', 'Outline', 'Ghost'],
  Size: ['Small', 'Medium', 'Large'],
  Breakpoint: ['Desktop', 'Tablet', 'Mobile'],
  Menu: ['Closed', 'Open'],
  Selected: ['False', 'True'],
  Checked: ['False', 'True'],
  Content: ['Placeholder', 'Filled'],
};
const ROW_PROPS = ['Type', 'Size', 'Breakpoint', 'Menu', 'Selected', 'Checked', 'Content', 'Style'];
const BUTTON_GROUPS: Record<string, string> = {
  Primary: 'Filled',
  Secondary: 'Filled',
  Outline: 'Outline',
  Ghost: 'Text and icon',
};

const rank = (list: string[], v: string | undefined) => {
  const i = list.indexOf(v ?? '');
  return i < 0 ? list.length : i;
};
const rowKeyOf = (v: KitVariant) =>
  ROW_PROPS.filter((k) => v.props[k] !== undefined)
    .map((k) => `${k}=${v.props[k]}`)
    .join(', ');
const rowLabelOf = (v: KitVariant) => {
  const parts = ROW_PROPS.filter((k) => v.props[k] !== undefined).map((k) => v.props[k]!);
  return parts.length ? parts.join(' / ') : 'Default';
};

export function gridOf(set: KitSet): KitGrid {
  const hasSurface = set.variants.some((v) => v.props.Surface !== undefined);
  const surfaceOf = (v: KitVariant): 'Light' | 'Dark' =>
    (hasSurface ? (v.props.Surface as 'Light' | 'Dark' | undefined) : v.surface) ?? 'Light';

  // Columns: the states present, in the usual order. Sets without a State property have one column.
  const stateOf = (v: KitVariant) => v.props.State ?? 'Default';
  const states = [...new Set(set.variants.map(stateOf))].sort(
    (a, b) => rank(STATE_ORDER, a) - rank(STATE_ORDER, b) || a.localeCompare(b),
  );

  // Rows: light before dark, then the other properties in their usual order.
  const rowMap = new Map<
    string,
    { key: string; label: string; surface: 'Light' | 'Dark'; first: KitVariant }
  >();
  for (const v of set.variants) {
    const surface = surfaceOf(v);
    const key = `${surface}|${rowKeyOf(v)}`;
    if (!rowMap.has(key)) rowMap.set(key, { key, label: rowLabelOf(v), surface, first: v });
  }
  const rowsSorted = [...rowMap.values()].sort((a, b) => {
    if (a.surface !== b.surface) return a.surface === 'Light' ? -1 : 1;
    for (const k of ROW_PROPS) {
      const d = rank(ORDERS[k] ?? [], a.first.props[k]) - rank(ORDERS[k] ?? [], b.first.props[k]);
      if (d) return d;
      const s = (a.first.props[k] ?? '').localeCompare(b.first.props[k] ?? '');
      if (s) return s;
    }
    return 0;
  });
  // Buttons are grouped by look, so Primary and Secondary sit under "Filled".
  const groupOf = (r: (typeof rowsSorted)[number]) =>
    set.key === 'button' ? (BUTTON_GROUPS[r.first.props.Type ?? ''] ?? 'Other') : null;
  if (set.key === 'button')
    rowsSorted.sort((a, b) => {
      if (a.surface !== b.surface) return a.surface === 'Light' ? -1 : 1;
      const ga = Object.values(BUTTON_GROUPS).indexOf(groupOf(a)!);
      const gb = Object.values(BUTTON_GROUPS).indexOf(groupOf(b)!);
      return ga - gb;
    });

  const sizeOf = (v: KitVariant) => ({ w: Math.max(1, v.src.box.w), h: Math.max(1, v.src.box.h) });
  const colW = states.map((st) =>
    Math.max(...set.variants.filter((v) => stateOf(v) === st).map((v) => sizeOf(v).w)),
  );
  const cols: KitGrid['cols'] = [];
  let x = LABEL_W + PAD;
  states.forEach((st, i) => {
    cols.push({ label: st, x, w: colW[i]! });
    x += colW[i]! + GAP;
  });
  const bandW = x - GAP + PAD - LABEL_W;

  const rows: KitGrid['rows'] = [];
  const groups: KitGrid['groups'] = [];
  const cells: KitGrid['cells'] = [];
  let y = HEAD_H;
  let lastGroup: string | null = null;
  let lastSurface: string | null = null;
  for (const r of rowsSorted) {
    const g = groupOf(r);
    if (g && (g !== lastGroup || r.surface !== lastSurface)) {
      groups.push({ title: g, y });
      y += DIVIDER_H;
    }
    lastGroup = g;
    lastSurface = r.surface;
    const members = set.variants.filter((v) => `${surfaceOf(v)}|${rowKeyOf(v)}` === r.key);
    const h = Math.max(...members.map((v) => sizeOf(v).h)) + PAD * 2;
    rows.push({ key: r.key, label: r.label, surface: r.surface, y, h });
    for (const v of members) {
      const c = cols[states.indexOf(stateOf(v))]!;
      const sz = sizeOf(v);
      cells.push({ variant: v.key, x: c.x, y: y + PAD, w: sz.w, h: sz.h });
    }
    y += h + ROW_GAP;
  }
  return {
    groups,
    rows,
    cols,
    cells,
    band: { x: LABEL_W, w: bandW },
    size: { w: LABEL_W + bandW, h: y - ROW_GAP },
  };
}

/** The grid as the kit script receives it: arrays instead of objects, to keep the script data small. */
export function gridData(g: KitGrid) {
  return {
    groups: g.groups.map((x) => [x.title, x.y] as const),
    rows: g.rows.map((r) => [r.label, r.surface, r.y, r.h] as const),
    cols: g.cols.map((c) => [c.label, c.x, c.w] as const),
    cells: g.cells.map((c) => [c.variant, c.x, c.y] as const),
    band: [g.band.x, g.band.w] as const,
    size: [g.size.w, g.size.h] as const,
  };
}
