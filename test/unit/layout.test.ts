import { describe, expect, it } from 'vitest';
import { layoutOf } from '../../src/design/layout.js';
import type { FramePart, UiNode } from '../../src/design/kit-types.js';
import { words } from './ui-el.js';

const cx = { frameId: '1:1', inside: () => null };
const box = (b: UiNode['b'], k: UiNode[], more: Partial<UiNode> = {}): UiNode => ({
  t: 'box',
  b,
  k,
  ...more,
});
const lay = (n: UiNode, wide = true) => layoutOf(n, 'X', cx, wide);

describe('layoutOf', () => {
  it('reads a column: gap, padding, and texts that start together', () => {
    const p = lay(
      box(
        [0, 0, 300, 120],
        [words('A', [24, 20, 80, 20]), words('B', [24, 48, 60, 20]), words('C', [24, 76, 60, 20])],
        {
          bg: '#ffffff',
        },
      ),
    );
    expect(p).toMatchObject({ dir: 'V', gap: 8, pad: [20, 24, 24, 24], align: 'MIN', h: 'hug', w: 300 });
    expect(p.kids.every((k) => k.w === 'hug')).toBe(true);
  });

  it('pushes the ends of a bar apart instead of keeping a huge gap', () => {
    const bar = [
      words('Logo', [32, 20, 60, 20]),
      words('Menu', [470, 20, 60, 20]),
      words('Login', [908, 20, 60, 20]),
    ];
    expect(lay(box([0, 0, 1000, 60], bar, { bg: '#ffffff' }))).toMatchObject({
      dir: 'H',
      justify: 'SPACE_BETWEEN',
      gap: 0,
      pad: [20, 32, 20, 32],
    });
  });

  it('keeps layers of different distances in groups', () => {
    const p = lay(
      box(
        [0, 0, 400, 200],
        [words('T', [0, 0, 50, 20]), words('S', [0, 24, 50, 20]), words('B', [0, 80, 50, 20])],
      ),
    );
    expect(p).toMatchObject({ dir: 'V', gap: 36 });
    expect((p.kids[0] as FramePart).gap).toBe(4);
  });

  it('gives a layer that starts further in its own padding', () => {
    const p = lay(
      box([0, 0, 240, 100], [words('Logo', [28, 0, 60, 20]), box([16, 40, 208, 40], [], { bg: '#eeeeee' })]),
    );
    expect(p.pad[3]).toBe(16);
    expect((p.kids[0] as FramePart).pad).toEqual([0, 0, 0, 12]);
  });

  it('lets a wrapped text have the width it wraps in', () => {
    const at = (w: number) =>
      lay(box([0, 0, 600, 60], [words('long', [0, 0, w, 40], { n: 2 })], { bg: '#ffffff' })).kids[0]!.w;
    expect(at(600)).toBe('fill');
    expect(at(400)).toBe(401);
  });

  it('lays only what covers another layer over it', () => {
    const p = lay(
      box(
        [0, 0, 200, 200],
        [box([0, 0, 200, 200], [], { bg: '#dddddd' }), box([150, 10, 40, 20], [], { bg: '#ff0000' })],
        {
          bg: '#ffffff',
        },
      ),
    );
    expect(p.kids.filter((k) => k.at)).toHaveLength(1);
  });
});
