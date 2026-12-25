import { describe, expect, it } from 'vitest';
import { deriveKit } from '../../src/design/kit.js';
import { gridOf } from '../../src/design/kit-grid.js';
import { row, screen } from './ui-el.js';

const quiet = { bg: null, fg: '#0b62d6', border: '#0b62d6', borderW: 1 };
const kit = deriveKit(
  [
    screen(
      [
        row('button', 'Go', { traits: { emphasis: 'high' }, icon: true }),
        row('button', 'More', { traits: { emphasis: 'medium' }, style: quiet }),
        row('button', 'Big', { traits: { emphasis: 'high' }, h: 56 }),
        row('nav-item', 'Home', { style: { bg: null, fg: '#ffffff', backdrop: '#0b2545' } }),
      ],
      { states: { 'button:#0b62d6null': { hover: { bg: '#063f8c' }, focus: { outline: '#000000 2' } } } },
    ),
  ],
  { maxSets: 9, states: ['hover', 'focus'] },
);
const button = kit.sets.find((s) => s.name === 'Button')!;

describe('the words on a board', () => {
  it('has a row per size with height, padding, gap, corners and text', () => {
    expect(button.doc.sizes.map((r) => [r[0], r[1], r[4], r[5]])).toEqual([
      ['Medium', '40', '8', '14/20, 600'],
      ['Large', '56', '8', '14/20, 600'],
    ]);
  });
  it('lists layers, properties and what the site does not have', () => {
    expect(button.doc.anatomy).toEqual(['Container', 'Leading icon (optional)', 'Label']);
    expect(button.doc.properties).toEqual([
      'Size: Medium, Large',
      'Variant: Primary, Secondary',
      'State: Default, Hover, Focus',
      'Leading icon: on or off, swap',
      'Label: text',
    ]);
    expect(button.doc.fromSite).toEqual(['Default', 'Hover', 'Focus']);
    expect(button.doc.notOnSite).toEqual(['Pressed', 'Disabled']);
  });
  it('has no properties to list for a component with one variant', () => {
    expect(kit.sets.find((s) => s.name === 'Nav item')!.doc.properties).toEqual(['Label: text']);
  });
  it('keeps every line short', () => {
    for (const s of kit.sets)
      for (const l of [s.doc.purpose, s.doc.use, s.doc.avoid, ...s.doc.notes])
        expect(l.length).toBeLessThanOrEqual(300);
  });
});

describe('gridOf', () => {
  it('has a column per state and a row per size and look', () => {
    const g = gridOf(button);
    expect(g.cols).toEqual(['Default', 'Hover', 'Focus']);
    expect(g.rows.map((r) => r.label).sort()).toEqual([
      'Primary · Large',
      'Primary · Medium',
      'Secondary · Large',
      'Secondary · Medium',
    ]);
    const cells = g.cells.map((c) => c.join());
    expect(new Set(cells).size).toBe(button.variants.length);
  });
  it('shows a component from a dark bar on the dark surface', () => {
    const g = gridOf(kit.sets.find((s) => s.name === 'Nav item')!);
    expect(g).toEqual({ rows: [{ label: 'Default', surface: 'Dark' }], cols: ['Default'], cells: [[0, 0]] });
  });
});
