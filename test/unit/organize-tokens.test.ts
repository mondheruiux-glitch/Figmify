import { describe, expect, it } from 'vitest';
import type { Profile } from '../../src/design/types.js';
import { tokensData } from '../../src/figma/design-data.js';
import { mockFigma, runScript, type N } from './figma-mock.js';
import { seedRun } from './seed-run.js';

const profile: Profile = {
  frames: 1,
  nodes: 9,
  colors: [
    { hex: '#ffffff', n: 9, text: 4, fill: 5, stroke: 0, control: 1 },
    { hex: '#111827', n: 6, text: 6, fill: 0, stroke: 0, control: 0 },
    { hex: '#00c685', n: 4, text: 0, fill: 4, stroke: 0, control: 3 },
  ],
  type: [
    { family: 'Inter', style: 'Regular', size: 14, lh: 20, ls: 0, n: 5, role: 'body', installed: true },
    {
      family: 'Instrument Serif',
      style: 'Regular',
      size: 72,
      lh: 72,
      ls: 0,
      n: 3,
      role: 'h1',
      installed: false,
      font: { family: 'Inter', style: 'Regular' },
    },
  ],
  space: [{ v: 8, n: 4 }],
  radius: [
    { v: 9999, n: 3 },
    { v: 12, n: 2 },
  ],
  shadows: [{ key: 'k', x: 0, y: 4, blur: 12, spread: 0, hex: '#000000', alpha: 0.1, n: 2 }],
};

interface Variable {
  name: string;
  scopes: string[];
  description: string;
  codeSyntax: Record<string, string>;
  valuesByMode: Record<string, { id?: string }>;
}

function setup() {
  const figma = mockFigma();
  const page = figma.createPage();
  const { store, run, config } = seedRun();
  store.setFigmaNode(run.id, 'page:tokens', page.id);
  store.event(run.id, 'design.profile', { areaKey: 'area:a1', profile });
  const bp = { areas: [{ id: 'a1', name: 'Shop', routes: [] }], flows: [] } as never;
  const data = () => tokensData(store, run.id, config, bp);
  const draw = async (d: object = data()) => {
    const out = await runScript(figma, 'figma/tokens.js', d);
    store.event(run.id, 'design.tokens', out);
    return out;
  };
  const variable = async (id: string) =>
    (await figma.variables.getVariableByIdAsync(id)) as unknown as Variable;
  return { figma, page, data, draw, variable };
}

describe('figma/tokens.js', () => {
  it('makes primitives and roles that point at them, each offered only where it fits', async () => {
    const { figma, draw, variable } = setup();
    const out = await draw();
    const cols = await figma.variables.getLocalVariableCollectionsAsync();
    expect(cols.map((c) => String(c.name).split(' · ')[0])).toEqual(['Primitives', 'Semantic']);
    expect(Object.keys(out.variables)).toEqual(
      expect.arrayContaining([
        'color/white',
        'space/8',
        'radius/none',
        'radius/full',
        'surface/default',
        'action/primary/default',
        'text/primary',
      ]),
    );
    const role = await variable(out.variables['text/primary']);
    const dark = Object.entries(out.variables).find(([n]) => /^color\/neutral\/9/.test(n))!;
    expect(Object.values(role.valuesByMode)[0]).toEqual({ type: 'VARIABLE_ALIAS', id: dark[1] });
    expect(role.scopes).toEqual(['TEXT_FILL']);
    expect((await variable(dark[1] as string)).scopes).toEqual([]); // its only use has a role
    expect((await variable(out.variables['space/8'])).scopes).toEqual(['GAP']);
    expect((await variable(out.variables['radius/full'])).scopes).toEqual(['CORNER_RADIUS']);
    for (const id of Object.values(out.variables))
      expect((await variable(id as string)).scopes).not.toContain('ALL_SCOPES');
  });
  it('makes a style with a substitute for a font Figma lacks, and says so', async () => {
    const { figma, page, draw } = setup();
    const out = await draw();
    expect(Object.keys(out.textStyles)).toEqual(['display/md', 'body/md']);
    expect(out.skippedFonts).toEqual(['Instrument Serif Regular']);
    const style = (await figma.getStyleByIdAsync(out.textStyles['display/md'])) as {
      fontName: { family: string };
      description: string;
    };
    expect(style.fontName.family).toBe('Inter');
    expect(style.description).toContain('Instrument Serif');
    expect(
      page.findAll((n: N) => n.type === 'TEXT').some((t) => t.characters.startsWith('Substitute for')),
    ).toBe(true);
  });
  it('draws one Section per group, below each other, with linked swatches, contrast and where it is used', async () => {
    const { page, draw } = setup();
    const out = await draw();
    const sections = page.children.filter((c) => c.type === 'SECTION');
    expect(sections.map((s) => s.name)).toEqual([
      'Design tokens',
      'Semantic colours',
      'Primitive colours',
      'Typography',
      'Spacing',
      'Radius',
      'Elevation',
    ]);
    expect(out.sheetId).toBe(sections[0]!.id);
    for (let i = 1; i < sections.length; i++)
      expect(sections[i]!.y).toBeGreaterThanOrEqual(sections[i - 1]!.y + sections[i - 1]!.height);
    const swatch = page.findAll((n: N) => n.type === 'RECTANGLE' && n.name === '#00c685')[0]!;
    expect((swatch.fills[0] as { boundVariables: { color: { id: string } } }).boundVariables.color.id).toBe(
      out.variables['action/primary/default'],
    );
    const texts = page.findAll((n: N) => n.type === 'TEXT').map((t) => t.characters);
    expect(texts).toContain('AAA on white (17.7:1) · no text on black (1.1:1)');
    expect(texts).toContain('Used 6× · Shop');
  });
  it('a second run reuses everything', async () => {
    const { figma, page, draw } = setup();
    const first = await draw();
    const second = await draw();
    expect(second.variables).toEqual(first.variables);
    expect(second.textStyles).toEqual(first.textStyles);
    expect(second.stale).toEqual([]);
    expect(await figma.variables.getLocalVariableCollectionsAsync()).toHaveLength(2);
    expect(await figma.getLocalTextStylesAsync()).toHaveLength(2);
    expect(page.children.filter((c) => c.type === 'SECTION')).toHaveLength(7);
  });
  it('without stored IDs it finds its own collections by name, also an old one, and leaves others alone', async () => {
    const { figma, data, draw } = setup();
    const other = figma.variables.createVariableCollection('Brand library');
    figma.variables.createVariable('text/primary', other, 'COLOR');
    const old = figma.variables.createVariableCollection(`lmcap · ${data().host}`);
    const fresh = data();
    const first = await draw(fresh);
    expect(first.collectionId).toBe(old.id);
    const again = await draw(fresh);
    expect(again.variables).toEqual(first.variables);
    expect(other.variableIds).toHaveLength(1);
  });
  it('lists variables that are no longer in the set, without deleting them', async () => {
    const { data, draw, variable } = setup();
    const first = await draw();
    const second = await draw({ ...data(), space: [] });
    expect(second.stale).toEqual(['space/8']);
    expect(await variable(first.variables['space/8'])).not.toBeNull();
  });
});
