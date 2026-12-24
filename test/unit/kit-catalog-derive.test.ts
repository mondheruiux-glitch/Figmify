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
const ui = (els: UiEl[]): UiFacts => ({ els, icons: [], states: {} });
const screen = (jobId: string, u: UiFacts, viewport = 'Desktop 1440', stateKey: string | null = null) => ({
  jobId,
  frameId: `F${jobId}`,
  viewport,
  stateKey,
  ui: u,
});
const o = { maxSets: 40, states: [] as Array<'hover' | 'focus' | 'pressed'> };

describe('deriveKit with catalog names', () => {
  it('splits buttons by emphasis and names inputs by type', () => {
    const kit = deriveKit(
      [
        screen(
          '1',
          ui([
            el('button', {
              group: 'button:a',
              label: 'Go',
              traits: { emphasis: 'high' },
              style: { bg: '#00c685' },
            }),
            el('button', {
              group: 'button:b',
              label: 'More',
              traits: { emphasis: 'medium' },
              style: { bg: '#e6e8e7' },
            }),
            el('input', {
              group: 'input:a',
              label: 'Find',
              traits: { inputType: 'search' },
              style: { border: '#667788', borderW: 1 },
            }),
            el('input', {
              group: 'input:b',
              label: 'Name',
              traits: { inputType: 'text' },
              style: { border: '#667788', borderW: 1 },
            }),
          ]),
        ),
      ],
      o,
    );
    const names = kit.sets.map((s) => s.name);
    expect(names).toEqual(
      expect.arrayContaining(['Button / Primary', 'Button / Secondary', 'Input / Search', 'Input / Text']),
    );
    expect(names).not.toContain('Button');
    const primary = kit.sets.find((s) => s.name === 'Button / Primary')!;
    expect(Object.keys(primary.variants[0]!.props).sort()).toEqual(['Size', 'State']); // no Type: it is in the name
    expect(new Set(kit.sets.map((s) => s.key)).size).toBe(kit.sets.length);
  });

  it('names cards by what is in them and numbers repeats', () => {
    const card = (g: string, traits: UiEl['traits']) => [
      el('card', {
        group: g,
        traits,
        style: { bg: '#fafafa', h: 200, radius: 12 },
        box: { x: 0, y: (y += 300), w: 260, h: 200 },
      }),
      el('card', {
        group: g,
        traits,
        style: { bg: '#fafafa', h: 200, radius: 12 },
        box: { x: 300, y: (y += 300), w: 260, h: 200 },
      }),
    ];
    const kit = deriveKit([screen('1', ui([...card('card:p', { hasPrice: true, hasImage: true })]))], o);
    expect(kit.sets.map((s) => s.name)).toContain('Card / Product');
  });

  it('makes sets for the new kinds and tells an overlay what it was seen after', () => {
    const kit = deriveKit(
      [
        screen(
          '1',
          ui([
            el('table', { group: 'table:a', label: '' }),
            el('breadcrumb', { group: 'breadcrumb:a', label: '' }),
            el('button', { traits: { emphasis: 'high' } }),
          ]),
        ),
        screen(
          '2',
          ui([el('dialog', { group: 'dialog:a', label: '', box: { x: 0, y: 0, w: 400, h: 300 } })]),
          'Desktop 1440',
          'menu-open',
        ),
      ],
      o,
    );
    const by = (n: string) => kit.sets.find((s) => s.name === n);
    expect(by('Table')).toBeTruthy();
    expect(by('Navigation / Breadcrumbs')).toBeTruthy();
    expect(by('Modal')!.description).toContain('Seen after: menu-open');
  });

  it('calls a menu button that only shows on mobile the mobile navigation', () => {
    const kit = deriveKit(
      [
        screen(
          '1',
          ui([el('menu-toggle', { group: 'menu-toggle:a', label: 'Menu', traits: { iconOnly: undefined } })]),
          'Mobile 390',
        ),
        screen('2', ui([el('button', { traits: { emphasis: 'high' } })]), 'Desktop 1440'),
      ],
      o,
    );
    expect(kit.sets.map((s) => s.name)).toContain('Navigation / Mobile');
  });

  it('keeps the old names when the capture has no traits', () => {
    const kit = deriveKit([screen('1', ui([el('button', { style: { bg: '#00c685' } })]))], o);
    expect(kit.sets.map((s) => s.name)).toContain('Button');
  });

  it('gives each set a documentation card and its accessibility findings', () => {
    const kit = deriveKit(
      [
        screen(
          '1',
          ui([
            el('button', {
              group: 'button:a',
              label: 'Go',
              box: { x: 0, y: 10, w: 60, h: 20 },
              traits: { emphasis: 'high' },
              style: { bg: '#7fd1ae', fg: '#ffffff', textColors: ['#ffffff'], backdrop: '#ffffff', h: 20 },
            }),
          ]),
        ),
      ],
      o,
    );
    const set = kit.sets.find((s) => s.name === 'Button / Primary')!;
    expect(set.doc!.purpose).toBe('The main action of a view or section.');
    expect(set.doc!.accessibility).toMatch(/Text contrast .* need 4\.5:1, try #/);
    expect(set.a11y!.map((x) => x.rule)).toEqual(expect.arrayContaining(['text-contrast', 'target-size']));
  });
});
