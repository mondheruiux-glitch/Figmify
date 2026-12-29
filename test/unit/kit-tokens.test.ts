import { describe, expect, it } from 'vitest';
import { deriveKit } from '../../src/design/kit.js';
import { needsOf, snapKit, styleFor } from '../../src/design/kit-tokens.js';
import { pack } from '../../src/design/pack.js';
import type { TokenSet } from '../../src/design/types.js';
import { row, screen } from './ui-el.js';

const kit = deriveKit([screen([row('button', 'Go', { w: 49 })])], { maxSets: 9, states: [] });
const text = (name: string, size: number, style = 'Regular', lh = 24) =>
  ({
    name,
    family: 'Inter',
    style,
    size,
    lh,
    ls: 0,
    n: 1,
    installed: true,
    use: 'text',
  }) as TokenSet['text'][number];
const tokens = {
  colors: [{ name: 'color/blue/60', hex: '#0c63d6' }],
  semantic: [],
  text: [],
  space: [8, 16].map((v) => ({ name: `space/${v}`, v })),
  radius: [{ name: 'radius/md', v: 6 }],
  shadows: [],
  raw: { space: 0, radius: 0 },
} as unknown as TokenSet;

describe('components and tokens', () => {
  it('lists the values a kit needs', () => {
    const n = needsOf(kit);
    expect(n.colors).toEqual(expect.arrayContaining(['#0b62d6', '#ffffff']));
    expect(n.radius).toEqual([{ v: 8, n: 1 }]);
    expect(n.fonts).toEqual([[14, 600, 20, 'Inter']]);
  });

  it('moves measured values to the nearest token, and the size table with them', () => {
    const snapped = snapKit(kit, tokens).sets[0]!;
    const { part } = snapped.variants[0]!;
    expect(part).toMatchObject({ fill: '#0c63d6', r: 6, gap: 8 });
    expect(part.pad.every((v) => [0, 8, 16].includes(v))).toBe(true);
    expect(snapped.doc.sizes[0]![4]).toBe('6');
  });

  it('joins sizes that became the same on the tokens, also where others use them', () => {
    // The same button, once with a font one step off: 2 px less high, but no size of its own.
    const two = structuredClone(kit);
    const s = two.sets[0]!;
    const one = s.variants[0]!;
    const size = (name: string, lh: number, h: number | 'hug') => ({
      ...structuredClone(one),
      key: `Size=${name}`,
      props: { Size: name },
      part: {
        ...structuredClone(one.part),
        h,
        kids: one.part.kids.map((k) => (k.p === 'text' ? { ...k, f: [14, 600, lh, 'Inter'] as const } : k)),
      },
    });
    s.variants = [size('Small', 19, 'hug'), size('Medium', 20, 'hug')] as typeof s.variants;
    const use = { p: 'use', name: 'Button', w: 'hug', h: 'hug', set: s.key, v: 'Size=Small' } as const;
    two.sets.push({
      ...structuredClone(s),
      key: 'card',
      name: 'Card',
      variants: [{ ...structuredClone(one), part: { ...structuredClone(one.part), kids: [use] } }],
    });
    const styled = { ...tokens, text: [text('label/md', 14, 'Semi Bold', 20)] } as unknown as TokenSet;
    const [button, card] = snapKit(two, styled).sets;
    expect(button!.variants.map((v) => v.key)).toEqual(['State=Default']);
    expect(button!.variants[0]!.uses).toHaveLength(2 * one.uses!.length);
    expect(button!.doc.properties.join()).not.toContain('Size');
    expect(card!.variants[0]!.part.kids[0]).toMatchObject({ v: 'State=Default' });

    s.variants[1]!.part.h = 56; // now the sizes really differ
    expect(snapKit(two, styled).sets[0]!.variants).toHaveLength(2);
  });

  it('is one component when only the width follows the screen', () => {
    const two = structuredClone(kit);
    const s = two.sets[0]!;
    const one = s.variants[0]!;
    const bar = (size: string, w: number) => ({
      ...structuredClone(one),
      key: `Size=${size}`,
      props: { Size: size },
      w,
      part: { ...structuredClone(one.part), w, min: 320, max: w },
    });
    s.variants = [bar('Mobile', 374), bar('Desktop', 1424)] as typeof s.variants;
    const [only, ...rest] = snapKit(two, tokens).sets[0]!.variants;
    expect(rest).toEqual([]);
    expect(only!.part).toMatchObject({ min: 320, max: 1424 });
  });

  it('keeps a colour that is no token', () => {
    const far = { ...tokens, colors: [{ name: 'color/red/50', hex: '#ff0000' }] } as unknown as TokenSet;
    expect(snapKit(kit, far).sets[0]!.variants[0]!.part.fill).toBe('#0b62d6');
  });

  it('finds the text style of a font, and none for a size far from all', () => {
    const list = [text('body/md', 16), text('body/md-bold', 16, 'Bold'), text('heading/xl', 32, 'Bold', 40)];
    expect(styleFor([16, 700, 24, 'Inter'], list)).toBe('body/md-bold');
    expect(styleFor([16, 400, 24, 'Inter'], list)).toBe('body/md');
    expect(styleFor([90, 700, 96, 'Inter'], list)).toBeNull();
  });
});

describe('pack', () => {
  const open = ({ value, table }: ReturnType<typeof pack>) => {
    const walk = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(walk);
      if (!v || typeof v !== 'object') return v;
      if ('$' in v) return walk(table[(v as { $: number }).$]);
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    };
    return walk(value);
  };
  it('writes a value that repeats once, and gives the same back', () => {
    const part = { fill: '#0b62d6', pad: [8, 16, 8, 16], kids: [{ p: 'text', s: 'Go to the next page' }] };
    const full = Array.from({ length: 20 }, (_, i) => ({ key: `v${i}`, part }));
    const packed = pack(full);
    expect(open(packed)).toEqual(full);
    expect(JSON.stringify(packed).length).toBeLessThan(JSON.stringify(full).length / 2);
  });
});
