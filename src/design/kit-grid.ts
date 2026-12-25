import type { KitSet, KitVariant } from './kit-types.js';

/** Where every variant of a component set goes on its board: states across, one row for each look and size. */
export interface KitGrid {
  rows: Array<{ label: string; surface: 'Light' | 'Dark' }>;
  cols: string[];
  /** Row and column of each variant, in the order of the set. */
  cells: Array<[row: number, col: number]>;
}

const rowOf = (v: KitVariant) =>
  [v.props.Variant, v.props.Size].filter((p) => p !== undefined).join(' · ') || 'Default';

export function gridOf(set: Pick<KitSet, 'variants'>): KitGrid {
  const stateOf = (v: KitVariant) => v.props.State ?? 'Default';
  const cols = [...new Set(set.variants.map(stateOf))];
  const surfaces = new Map(set.variants.map((v) => [rowOf(v), v.surface]));
  // Light rows before dark ones.
  const rows = [...surfaces]
    .map(([label, surface]) => ({ label, surface }))
    .sort((a, b) => Number(a.surface === 'Dark') - Number(b.surface === 'Dark'));
  return {
    rows,
    cols,
    cells: set.variants.map((v) => [rows.findIndex((r) => r.label === rowOf(v)), cols.indexOf(stateOf(v))]),
  };
}
