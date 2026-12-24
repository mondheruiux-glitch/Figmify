import { describe, expect, it } from 'vitest';
import { RunConfigSchema } from '../../src/config/schema.js';
import { codeNames } from '../../src/design/export.js';
import { deriveTokens } from '../../src/design/tokens.js';
import type { Profile } from '../../src/design/types.js';
import { mockFigma, runScript, type N } from './figma-mock.js';

const profile: Profile = {
  frames: 1,
  nodes: 9,
  colors: [
    { hex: '#ffffff', n: 9, text: 4, fill: 5, stroke: 0, control: 1 },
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
    },
  ],
  space: [{ v: 8, n: 4 }],
  radius: [
    { v: 9999, n: 3 },
    { v: 12, n: 2 },
  ],
  shadows: [{ key: 'k', x: 0, y: 4, blur: 12, spread: 0, hex: '#000000', alpha: 0.1, n: 2 }],
};
const tokens = deriveTokens(
  profile,
  [{ name: '--color-brand', value: '#00c685' }],
  RunConfigSchema.shape.design.parse({}),
);

function setup() {
  const figma = mockFigma();
  const page = figma.createPage();
  const data = {
    mode: 'tokens',
    runId: 'r',
    host: 'lamps.test',
    pageId: page.id,
    collectionId: null as string | null,
    previous: null as unknown,
    tokens,
    code: codeNames(tokens),
  };
  return { figma, page, data };
}

describe('figma/tokens.js', () => {
  it('creates the collection, variables, styles and a sheet whose swatches are bound', async () => {
    const { figma, page, data } = setup();
    const out = await runScript(figma, 'figma/tokens.js', data);
    const cols = await figma.variables.getLocalVariableCollectionsAsync();
    expect(cols).toHaveLength(1);
    expect(cols[0]!.name).toBe('lmcap · lamps.test');
    expect(Object.keys(out.variables).sort()).toEqual(
      ['color/brand', 'radius/full', 'radius/sm', 'space/8', 'text/primary'].sort(),
    );
    expect(Object.keys(out.textStyles)).toEqual(['body/lg']);
    expect(out.skippedFonts).toEqual(['Instrument Serif Regular']);
    expect(Object.keys(out.effectStyles)).toEqual(['shadow/sm']);
    const brand = (await figma.variables.getVariableByIdAsync(out.variables['color/brand'])) as unknown as {
      codeSyntax: Record<string, string>;
      scopes: string[];
    };
    expect(brand.codeSyntax.WEB).toBe('var(--color-brand)');
    expect(brand.scopes).toContain('ALL_FILLS');
    const swatch = page.findAll((n: N) => n.type === 'RECTANGLE' && n.name === '#00c685')[0]!;
    expect((swatch.fills[0] as { boundVariables: { color: { id: string } } }).boundVariables.color.id).toBe(
      out.variables['color/brand'],
    );
    expect(page.children.filter((c) => c.type === 'SECTION')).toHaveLength(1);
  });
  it('a second run reuses the collection, variables and styles', async () => {
    const { figma, page, data } = setup();
    const first = await runScript(figma, 'figma/tokens.js', data);
    const second = await runScript(figma, 'figma/tokens.js', {
      ...data,
      collectionId: first.collectionId,
      previous: {
        variables: first.variables,
        textStyles: first.textStyles,
        effectStyles: first.effectStyles,
      },
    });
    expect(second.variables).toEqual(first.variables);
    expect(second.textStyles).toEqual(first.textStyles);
    expect((await figma.variables.getLocalVariableCollectionsAsync()).length).toBe(1);
    expect((await figma.getLocalTextStylesAsync()).length).toBe(1);
    expect(page.children.filter((c) => c.type === 'SECTION')).toHaveLength(1);
  });
  it('even without stored IDs a rerun finds its own variables by name and never touches other collections', async () => {
    const { figma, data } = setup();
    const other = figma.variables.createVariableCollection('Brand library');
    figma.variables.createVariable('color/brand', other, 'COLOR');
    const first = await runScript(figma, 'figma/tokens.js', data);
    const again = await runScript(figma, 'figma/tokens.js', { ...data, collectionId: first.collectionId });
    expect(again.variables).toEqual(first.variables);
    expect(other.variableIds).toHaveLength(1);
  });
  it('lists variables that are no longer in the set as stale, without deleting them', async () => {
    const { figma, data } = setup();
    const first = await runScript(figma, 'figma/tokens.js', data);
    const trimmed = { ...tokens, space: [] };
    const second = await runScript(figma, 'figma/tokens.js', {
      ...data,
      tokens: trimmed,
      collectionId: first.collectionId,
      previous: {
        variables: first.variables,
        textStyles: first.textStyles,
        effectStyles: first.effectStyles,
      },
    });
    expect(second.stale).toEqual(['space/8']);
    expect(await figma.variables.getVariableByIdAsync(first.variables['space/8'])).not.toBeNull();
  });
});
