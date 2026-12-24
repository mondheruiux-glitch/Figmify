import { describe, expect, it } from 'vitest';
import { LABEL_W, gridOf } from '../../src/design/kit-grid.js';
import type { KitSet, KitVariant } from '../../src/design/kit-types.js';

const v = (props: Record<string, string>, w = 120, h = 40, surface?: 'Light' | 'Dark'): KitVariant => ({
  key: Object.entries(props)
    .map(([k, x]) => `${k}=${x}`)
    .join(', '),
  props,
  src: { frameId: 'F', box: { x: 0, y: 0, w, h } },
  label: 'x',
  ...(surface ? { surface } : {}),
});
const set = (key: string, variants: KitVariant[]): KitSet => ({
  key,
  category: 'Buttons',
  name: 'Button',
  description: '',
  uses: 1,
  screens: 1,
  variants,
});
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('gridOf', () => {
  const button = set('button', [
    v({ Type: 'Primary', Size: 'Large', State: 'Default' }, 160, 56),
    v({ Type: 'Primary', Size: 'Large', State: 'Hover' }, 160, 56),
    v({ Type: 'Primary', Size: 'Large', State: 'Disabled' }, 160, 56),
    v({ Type: 'Primary', Size: 'Medium', State: 'Default' }, 120, 44),
    v({ Type: 'Outline', Size: 'Medium', State: 'Default' }, 140, 44),
    v({ Type: 'Outline', Size: 'Medium', State: 'Hover' }, 140, 44),
  ]);

  it('puts states across in the usual order and one row per type and size', () => {
    const g = gridOf(button);
    expect(g.cols.map((c) => c.label)).toEqual(['Default', 'Hover', 'Disabled']);
    expect(g.rows.map((r) => r.label)).toEqual(['Primary / Medium', 'Primary / Large', 'Outline / Medium']);
  });

  it('groups buttons by look', () => {
    const g = gridOf(button);
    expect(g.groups.map((x) => x.title)).toEqual(['Filled', 'Outline']);
  });

  it('gives each column the width of its widest variant and each row the height of its tallest', () => {
    const g = gridOf(button);
    expect(g.cols[0]!.w).toBe(160);
    expect(g.cols[1]!.w).toBe(160);
    expect(g.rows.find((r) => r.label === 'Primary / Large')!.h).toBe(56 + 32);
  });

  it('keeps every cell inside its band and no two cells overlap', () => {
    const g = gridOf(button);
    for (const c of g.cells) {
      expect(c.x).toBeGreaterThanOrEqual(g.band.x);
      expect(c.x + c.w).toBeLessThanOrEqual(g.band.x + g.band.w);
      expect(c.y + c.h).toBeLessThanOrEqual(g.size.h);
    }
    for (let i = 0; i < g.cells.length; i++)
      for (let j = i + 1; j < g.cells.length; j++) expect(overlap(g.cells[i]!, g.cells[j]!)).toBe(false);
    expect(g.band.x).toBe(LABEL_W);
  });

  it('puts light rows before dark rows when the set has a Surface property', () => {
    const g = gridOf(
      set('link', [
        v({ Surface: 'Dark', State: 'Default' }),
        v({ Surface: 'Light', State: 'Default' }),
        v({ Surface: 'Dark', State: 'Focus' }),
      ]),
    );
    expect(g.rows.map((r) => r.surface)).toEqual(['Light', 'Dark']);
    expect(g.cells).toHaveLength(3);
  });

  it('uses one column for a set without a State, one row per breakpoint', () => {
    const g = gridOf(
      set('navbar', [
        v({ Breakpoint: 'Mobile', Menu: 'Closed' }, 390, 72),
        v({ Breakpoint: 'Desktop', Menu: 'Closed' }, 1440, 80),
        v({ Breakpoint: 'Tablet', Menu: 'Closed' }, 768, 80),
      ]),
    );
    expect(g.cols.map((c) => c.label)).toEqual(['Default']);
    expect(g.rows.map((r) => r.label)).toEqual(['Desktop / Closed', 'Tablet / Closed', 'Mobile / Closed']);
    expect(g.cols[0]!.w).toBe(1440);
  });

  it('takes the row surface from the variants when the set has no Surface property', () => {
    const g = gridOf(
      set('nav-item', [v({ State: 'Default' }, 100, 40, 'Dark'), v({ State: 'Focus' }, 100, 40, 'Dark')]),
    );
    expect(g.rows).toHaveLength(1);
    expect(g.rows[0]!.surface).toBe('Dark');
  });
});
