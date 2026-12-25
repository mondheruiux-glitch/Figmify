import { describe, expect, it } from 'vitest';
import { deriveKit, variantKey } from '../../src/design/kit.js';
import type { FramePart, Part, UiEl } from '../../src/design/kit-types.js';
import { row, screen, words } from './ui-el.js';

const derive = (els: UiEl[], states: Record<string, object> = {}, maxSets = 40) =>
  deriveKit([screen(els, { states: states as never })], { maxSets, states: ['hover', 'focus', 'pressed'] });
const set = (kit: ReturnType<typeof deriveKit>, name: string) => kit.sets.find((s) => s.name === name)!;
const kid = (p: FramePart, name: string) =>
  p.kids.find((k) => k.name === name) as Part & Record<string, unknown>;
const quiet = { bg: null, fg: '#0b62d6', border: '#0b62d6', borderW: 1 };

describe('deriveKit: small components', () => {
  it('makes one Button set of Size, Variant and State, with every combination', () => {
    const kit = derive(
      [
        row('button', 'Save', { traits: { emphasis: 'high' } }),
        row('button', 'Send', { traits: { emphasis: 'high' } }),
        row('button', 'Large', { traits: { emphasis: 'high' }, h: 56 }),
        row('button', 'Cancel', { traits: { emphasis: 'medium' }, style: quiet }),
      ],
      { 'button:#0b62d6null': { hover: { bg: '#063f8c' } } },
    );
    expect(kit.sets.map((s) => s.name)).toEqual(['Button']);
    const { variants, uses, doc } = kit.sets[0]!;
    expect(variants.map((v) => v.key).sort()).toEqual(
      ['Medium', 'Large']
        .flatMap((s) =>
          ['Primary', 'Secondary'].flatMap((l) =>
            ['Default', 'Hover'].map((st) => variantKey({ Size: s, Variant: l, State: st })),
          ),
        )
        .sort(),
    );
    expect(uses).toBe(4);
    // What the site never shows together is drawn, and said.
    expect(variants.filter((v) => v.from === 'combined')).toHaveLength(2);
    expect(doc.notes.join()).toContain('Large Secondary');
    expect(doc.notOnSite).toEqual(['Focus', 'Pressed', 'Disabled']);
  });

  it('hugs its content, keeps the height and names layers by what they are', () => {
    const { part } = derive([row('button', 'Save', { icon: true })]).sets[0]!.variants[0]!;
    expect(part).toMatchObject({ w: 'hug', h: 40, dir: 'H', gap: 8, align: 'CENTER', fill: '#0b62d6', r: 8 });
    expect(part.kids.map((k) => [k.name, k.prop])).toEqual([
      ['Leading icon', 'Leading icon'],
      ['Label', 'Label'],
    ]);
    expect(kid(part, 'Label')).toMatchObject({ s: 'Save', w: 'hug', c: '#ffffff' });
  });

  it('counts padding from inside the border', () => {
    const { part } = derive([row('button', 'Go', { style: { ...quiet, borderW: 2 } })]).sets[0]!.variants[0]!;
    expect(part).toMatchObject({ sw: 2, pad: [8, 14, 8, 14] });
  });

  it('draws only the states the site has', () => {
    const states = derive([row('button', 'Go')]).sets[0]!.variants.map((v) => v.key);
    expect(states).toEqual(['State=Default']);
  });

  it('joins looks nobody can tell apart', () => {
    const kit = derive([row('button', 'A'), row('button', 'B', { style: { bg: '#0c63d5' }, h: 41 })]);
    expect(kit.sets[0]!.variants).toHaveLength(1);
    expect(kit.sets[0]!.uses).toBe(2);
  });

  it('uses the fade of a disabled button for every look, and links a state it does not draw', () => {
    const off = row('button', 'Wait', { flags: { disabled: true }, style: { opacity: 0.4 } });
    const kit = derive([row('button', 'Go'), row('button', 'More', { style: quiet }), off]);
    const faded = kit.sets[0]!.variants.filter((v) => v.props.State === 'Disabled');
    expect(faded.map((v) => v.part.opacity)).toEqual([0.4, 0.4]);
    expect(kit.sets[0]!.uses).toBe(3);
  });

  it('gives fields a width with limits, and a filling value', () => {
    const { part } = derive([
      row('input', 'Your name', {
        w: 320,
        style: { bg: '#ffffff', fg: '#555555', border: '#888888', borderW: 1 },
      }),
    ]).sets[0]!.variants[0]!;
    expect(part).toMatchObject({ w: 320, max: 320, justify: 'MIN' });
    expect(part.min).toBeGreaterThan(0);
    expect(kid(part, 'Value')).toMatchObject({ w: 'fill' });
  });

  it('puts the current item of a menu in the same set', () => {
    const kit = derive([
      row('nav-item', 'Home', { flags: { current: true }, group: 'n' }),
      row('nav-item', 'Prices', { style: { bg: null, fg: '#222222' }, group: 'n' }),
      row('nav-item', '2', { traits: { inPages: true }, style: quiet }),
    ]);
    expect(kit.sets.map((s) => s.name)).toEqual(['Page number', 'Nav item']);
    expect(set(kit, 'Nav item').variants.map((v) => v.key)).toEqual(['Variant=Default', 'Variant=Current']);
  });

  it('starts the content of a list item at the left', () => {
    const item = row('nav-item', 'Home', { w: 208 });
    item.tree!.k![0]!.b[0] = item.box.x + 12;
    const { part } = derive([item]).sets[0]!.variants[0]!;
    expect(part).toMatchObject({ justify: 'MIN', pad: [10, 12, 10, 12] });
  });

  it('never makes more than 30 variants in a set', () => {
    const colors = ['#aa0000', '#00aa00', '#0000aa', '#aaaa00', '#00aaaa', '#aa00aa', '#555555'];
    const kit = derive(
      colors.flatMap((bg) => [
        row('button', 'Go', { style: { bg } }),
        row('button', 'Go', { style: { bg }, h: 56 }),
      ]),
      Object.fromEntries(
        colors.map((bg) => [
          `button:${bg}null`,
          { hover: { opacity: 0.9 }, focus: { outline: '#000000 2' }, pressed: { opacity: 0.8 } },
        ]),
      ),
    );
    for (const s of kit.sets) {
      expect(s.variants.length).toBeLessThanOrEqual(30);
      expect(new Set(s.variants.map((v) => v.key)).size).toBe(s.variants.length);
    }
    expect(kit.sets.length).toBeGreaterThan(1);
  });

  it('leaves out what is no control, what cannot be seen and what was not measured, and says so', () => {
    const kit = derive([
      row('button', 'Go'),
      row('button', 'Banner', { w: 700, h: 200 }),
      row('button', 'Ghost', { style: { bg: null, fg: '#ffffff', textColors: ['#fefefe'] } }),
      { ...row('tag', 'Old'), tree: undefined },
    ]);
    expect(kit.sets.map((s) => s.name)).toEqual(['Button']);
    expect(kit.dropped).toEqual(
      expect.arrayContaining([
        { kind: 'button', reason: 'not-a-control', count: 1 },
        { kind: 'tag', reason: 'not-measured', count: 1 },
      ]),
    );
  });

  it('shows a component on the background it has on the site', () => {
    const dark = { bg: null, fg: '#ffffff', backdrop: '#0b2545' };
    const kit = derive([
      row('nav-item', 'Home', { style: dark }),
      row('button', 'Go', { style: { bg: '#ffffff', fg: '#111111' } }),
    ]);
    expect(kit.palette).toEqual({ light: '#ffffff', dark: '#0b2545' });
    expect(set(kit, 'Nav item').variants[0]!.surface).toBe('Dark');
    expect(set(kit, 'Button').variants[0]!.surface).toBe('Light'); // white, but on a white page
  });
});

/** A card with a picture, a title and a button. */
const card = (x: number, title: string, button: number): UiEl => ({
  ...row('card', '', { w: 300, h: 316, at: [x, 0], style: { bg: '#ffffff', fg: '#222222' }, group: 'c' }),
  tree: {
    t: 'box',
    b: [x, 0, 300, 316],
    bg: '#ffffff',
    r: 12,
    k: [
      { t: 'image', b: [x, 0, 300, 200] },
      words(title, [x + 16, 216, 100, 20], { h: 'heading', c: '#222222' }),
      { t: 'ref', b: [x + 16, 252, 64, 40], e: button },
    ],
  },
});

describe('deriveKit: components made of others', () => {
  const kit = derive([
    row('button', 'Buy', { at: [16, 252], w: 64 }),
    row('button', 'Buy', { at: [336, 252], w: 64 }),
    card(0, 'Lamp', 0),
    card(320, 'Chair', 1),
  ]);

  it('holds instances of the smaller ones, not copies', () => {
    const c = kit.sets.find((s) => s.name.startsWith('Card'))!;
    expect(c).toMatchObject({ level: 'Organisms', uses: 2 });
    expect(kit.sets.indexOf(c)).toBeGreaterThan(kit.sets.indexOf(set(kit, 'Button')));
    const uses: Part[] = [];
    const walk = (p: Part) => {
      if (p.p === 'use') uses.push(p);
      if (p.p === 'frame') p.kids.forEach(walk);
    };
    walk(c.variants[0]!.part);
    expect(uses).toEqual([expect.objectContaining({ set: 'button', name: 'Button', s: ['Buy'] })]);
  });

  it('keeps the sets others are made of when there are too many', () => {
    const few = deriveKit(
      [screen([row('button', 'Buy', { at: [16, 252], w: 64 }), card(0, 'Lamp', 0), card(320, 'Chair', 0)])],
      {
        maxSets: 1,
        states: [],
      },
    );
    expect(few.sets.map((s) => s.key)).toContain('button');
  });

  it('never puts the words of the page in a name or a rule', () => {
    const said = JSON.stringify(kit.sets.map((s) => [s.name, s.key, s.doc, s.variants.map((v) => v.key)]));
    expect(said).not.toMatch(/Lamp|Chair|Buy/);
  });
});
