import { describe, expect, it } from 'vitest';
import { deriveKit } from '../../src/design/kit.js';
import type { UiEl, UiFacts } from '../../src/design/kit-types.js';

const base = {
  bg: null,
  fg: '#000000',
  border: null,
  borderW: 0,
  radius: 8,
  family: 'Inter',
  weight: 600,
  size: 15,
  h: 40,
  padX: 20,
  outline: null,
  underline: false,
  opacity: 1,
};
let y = 0;
const el = (
  kind: UiEl['kind'],
  over: Partial<Omit<UiEl, 'style'>> & { style?: Partial<UiEl['style']> } = {},
): UiEl => ({
  kind,
  box: { x: 10, y: (y += 50), w: 120, h: 40 },
  label: kind,
  group: `${kind}:aaaa0001`,
  region: 'main',
  flags: {},
  ...over,
  style: { ...base, ...(over.style ?? {}) },
});
const ui = (els: UiEl[], states: UiFacts['states'] = {}): UiFacts => ({ els, icons: [], states });
const screen = (jobId: string, u: UiFacts, viewport = 'Desktop 1440', stateKey: string | null = null) => ({
  jobId,
  frameId: `F${jobId}`,
  viewport,
  stateKey,
  ui: u,
});
const all = { maxSets: 24, states: ['hover', 'focus', 'pressed'] as Array<'hover' | 'focus' | 'pressed'> };

describe('deriveKit', () => {
  it('builds Button with Type × Size × State from styles, deltas and flags', () => {
    const primary = el('button', { group: 'button:p', label: 'Get a quote', style: { bg: '#00c685' } });
    const small = el('button', { group: 'button:ps', label: 'Start', style: { bg: '#00c685', h: 32 } });
    const off = el('button', {
      group: 'button:p',
      label: 'Sold out',
      flags: { disabled: true },
      style: { bg: '#00c685', opacity: 0.5 },
    });
    const outline = el('button', {
      group: 'button:o',
      label: 'Learn more',
      style: { border: '#0a1a14', borderW: 1 },
    });
    const kit = deriveKit(
      [
        screen(
          'j1',
          ui([primary, small, off, outline], {
            'button:p': { hover: { bg: '#00a870' }, focus: { outline: '#0a1a14 2' } },
          }),
        ),
      ],
      all,
    );
    const btn = kit.sets.find((s) => s.key === 'button')!;
    expect(btn.category).toBe('Buttons');
    expect(btn.variants.map((v) => v.key).sort()).toEqual([
      'Type=Outline, Size=Medium, State=Default',
      'Type=Primary, Size=Medium, State=Default',
      'Type=Primary, Size=Medium, State=Disabled',
      'Type=Primary, Size=Medium, State=Focus',
      'Type=Primary, Size=Medium, State=Hover',
      'Type=Primary, Size=Small, State=Default',
    ]);
    const hover = btn.variants.find((v) => v.props.State === 'Hover')!;
    expect(hover.delta).toEqual({ bg: '#00a870' });
    expect(hover.src).toEqual(
      btn.variants.find((v) => v.key === 'Type=Primary, Size=Medium, State=Default')!.src,
    );
    expect(btn.variants.find((v) => v.props.State === 'Disabled')!.src.box.y).toBe(off.box.y);
  });

  it('makes nav items with Current and the bar per breakpoint and menu state', () => {
    const items = [
      el('nav-item', { group: 'nav-item:n', region: 'nav', flags: { current: true } }),
      el('nav-item', { group: 'nav-item:n', region: 'nav' }),
    ];
    const bar = (h: number) =>
      el('navbar', { group: 'navbar:b', region: 'header', box: { x: 0, y: 0, w: 390, h } });
    const kit = deriveKit(
      [
        screen('d', ui([el('navbar'), ...items], { 'nav-item:n': { hover: { bg: '#1f3a2f' } } })),
        screen('m', ui([bar(64)]), 'Mobile 390'),
        screen('mo', ui([bar(480)]), 'Mobile 390', 'menu-open'),
      ],
      { maxSets: 24, states: ['hover'] },
    );
    expect(
      kit.sets
        .find((s) => s.key === 'nav-item')!
        .variants.map((v) => v.props.State)
        .sort(),
    ).toEqual(['Current', 'Default', 'Hover']);
    expect(
      kit.sets
        .find((s) => s.key === 'navbar')!
        .variants.map((v) => v.key)
        .sort(),
    ).toEqual([
      'Breakpoint=Desktop, Menu=Closed',
      'Breakpoint=Mobile, Menu=Closed',
      'Breakpoint=Mobile, Menu=Open',
    ]);
  });

  it('never invents a state that has no delta, and caps sets in category order', () => {
    const kit = deriveKit(
      [
        screen(
          'j',
          ui(
            [
              el('link', { group: 'link:l' }),
              el('badge', { group: 'badge:x', style: { bg: '#e6f9f2', h: 20 } }),
            ],
            { 'link:l': { hover: {} } },
          ),
        ),
      ],
      { maxSets: 1, states: ['hover'] },
    );
    expect(kit.sets).toHaveLength(1);
    expect(kit.sets[0]!.key).toBe('link');
    expect(kit.sets[0]!.variants.map((v) => v.props.State)).toEqual(['Default']);
  });

  it('counts uses and screens, and names cards by letter, never from page text', () => {
    const c = (j: string) =>
      screen(
        j,
        ui([
          el('card', { group: 'card:c1', label: '', box: { x: 0, y: 0, w: 280, h: 200 } }),
          el('card', { group: 'card:c1', label: '', box: { x: 300, y: 0, w: 280, h: 200 } }),
        ]),
      );
    const kit = deriveKit([c('a'), c('b')], { maxSets: 24, states: [] });
    const card = kit.sets.find((s) => s.category === 'Cards')!;
    expect(card.name).toBe('Card / A');
    expect([card.uses, card.screens]).toEqual([4, 2]);
  });

  it('gives tabs and badges their own properties and keeps variant keys unique', () => {
    const kit = deriveKit(
      [
        screen(
          'j',
          ui(
            [
              el('tab', { group: 'tab:t', flags: { selected: true } }),
              el('tab', { group: 'tab:t' }),
              el('badge', { group: 'badge:a', style: { bg: '#e6f9f2', h: 20 } }),
              el('badge', { group: 'badge:b', style: { bg: '#dff5ea', h: 20 } }),
            ],
            { 'tab:t': { hover: { bg: '#eeeeee' } } },
          ),
        ),
      ],
      { maxSets: 24, states: ['hover'] },
    );
    const tab = kit.sets.find((s) => s.key === 'tab')!;
    expect(tab.variants.map((v) => v.key).sort()).toEqual([
      'Selected=False, State=Default',
      'Selected=False, State=Hover',
      'Selected=True, State=Default',
    ]);
    const keys = kit.sets.find((s) => s.key === 'badge')!.variants.map((v) => v.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('leaves out look-alike things and says so', () => {
    const real = el('button', { group: 'button:a', label: 'Start', style: { bg: '#00c685' } });
    const banner = el('button', {
      group: 'button:b',
      label: 'What is included',
      box: { x: 0, y: 0, w: 348, h: 72 },
    });
    const row = el('button', { group: 'button:c', label: 'Row', box: { x: 0, y: 0, w: 917, h: 40 } });
    const sentence = el('button', {
      group: 'button:d',
      label: 'A long sentence that is not a label at all',
    });
    const pill = el('card', {
      group: 'card:pill',
      box: { x: 0, y: 0, w: 200, h: 36 },
      style: { radius: 9999 },
    });
    const kit = deriveKit([screen('j', ui([real, banner, row, sentence, pill]))], all);
    expect(kit.sets.find((s) => s.key === 'button')!.variants).toHaveLength(1);
    expect(kit.sets.some((s) => s.category === 'Cards')).toBe(false);
    expect(kit.dropped).toEqual(
      expect.arrayContaining([
        { kind: 'button', reason: 'not-a-control', count: 3 },
        { kind: 'card', reason: 'not-a-control', count: 1 },
      ]),
    );
  });

  it('keeps one card of two that look the same', () => {
    const card = (g: string) =>
      el('card', { group: g, box: { x: 0, y: 0, w: 271, h: 127 }, style: { bg: '#ffffff' } });
    const kit = deriveKit(
      [screen('j', ui([card('card:d'), card('card:d'), card('card:e'), card('card:e')]))],
      all,
    );
    expect(kit.sets.filter((s) => s.category === 'Cards')).toHaveLength(1);
    expect(kit.dropped).toContainEqual({ kind: 'card', reason: 'duplicate', count: 1 });
  });

  it('does not make a variant of a state that only changes opacity, and describes it instead', () => {
    const b = el('button', { group: 'button:p', style: { bg: '#00c685' } });
    const kit = deriveKit(
      [screen('j', ui([b], { 'button:p': { hover: { opacity: 0.85 }, focus: { outline: '#0a1a14 2' } } }))],
      all,
    );
    const btn = kit.sets.find((s) => s.key === 'button')!;
    expect(btn.variants.map((v) => v.props.State).sort()).toEqual(['Default', 'Focus']);
    expect(btn.description).toContain('Hover: 85% opacity.');
    expect(kit.dropped).toContainEqual({ kind: 'button', reason: 'opacity-only', count: 1 });
  });

  it('leaves out a component whose text matches its own fill, with no border', () => {
    const ghost = el('button', {
      group: 'button:g',
      style: { bg: '#ffffff', textColors: ['#ffffff'] },
    });
    const ok = el('button', { group: 'button:ok', style: { bg: '#00c685', textColors: ['#061510'] } });
    const kit = deriveKit([screen('j', ui([ghost, ok]))], {
      ...all,
      palette: { light: '#ffffff', dark: '#061510' },
    });
    expect(kit.sets.find((s) => s.key === 'button')!.variants.map((v) => v.label)).toHaveLength(1);
    expect(kit.dropped).toContainEqual({ kind: 'button', reason: 'invisible', count: 1 });
  });

  it('shows white nav text on the dark surface and adds a Surface property only when both surfaces occur', () => {
    const pal = { light: '#ffffff', dark: '#061510' };
    const onDark = el('nav-item', {
      group: 'nav-item:a',
      region: 'nav',
      style: { backdrop: '#061510', textColors: ['#ffffff'] },
    });
    const onLight = el('button', {
      group: 'button:a',
      style: { bg: '#00c685', backdrop: '#ffffff', textColors: ['#ffffff'] },
    });
    const dark = el('button', {
      group: 'button:b',
      style: { bg: '#f8f8f8', backdrop: '#061510', textColors: ['#101828'] },
    });
    const kit = deriveKit([screen('j', ui([onDark, onLight, dark]))], { ...all, palette: pal });
    expect(kit.sets.find((s) => s.key === 'nav-item')!.variants[0]!.surface).toBe('Dark');
    const btn = kit.sets.find((s) => s.key === 'button')!;
    expect(btn.variants.map((v) => v.props.Surface).sort()).toEqual(['Dark', 'Light']);
    expect(kit.sets.find((s) => s.key === 'nav-item')!.variants[0]!.props.Surface).toBeUndefined();
  });
});
