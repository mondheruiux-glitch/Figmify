import { describe, expect, it } from 'vitest';
import { buildFrame } from './design-fixture.js';
import { mockFigma, runScript, type N } from './figma-mock.js';

async function setup() {
  const figma = mockFigma();
  const built = buildFrame(figma);
  const col = figma.variables.createVariableCollection('c');
  const mk = (name: string, type: string) =>
    figma.variables.createVariable(name, col, type) as unknown as { id: string };
  const white = mk('text/primary', 'COLOR');
  const brand = mk('brand/primary', 'COLOR');
  const space = mk('space/8', 'FLOAT');
  const pad = mk('space/24', 'FLOAT');
  const full = mk('radius/full', 'FLOAT');
  const style = figma.createTextStyle();
  style.fontName = { family: 'Inter', style: 'Regular' };
  style.fontSize = 14;
  style.lineHeight = { unit: 'PIXELS', value: 20 };
  const shadow = figma.createEffectStyle();
  shadow.effects = [{ type: 'DROP_SHADOW' }];
  const data = {
    mode: 'bind',
    runId: 'r',
    areaKey: 'area:a1',
    frameIds: [built.frame.id],
    near: 0.05,
    colors: [
      { hex: '#ffffff', id: white.id },
      { hex: '#00c685', id: brand.id },
    ],
    space: [
      { v: 8, id: space.id },
      { v: 24, id: pad.id },
    ],
    radius: [{ v: 9999, id: full.id }],
    text: [
      {
        family: 'Inter',
        style: 'Regular',
        size: 14,
        lh: 20,
        ls: 0,
        font: { family: 'Inter', style: 'Regular' },
        id: style.id,
      },
    ],
    shadows: [{ key: '0,4,12,0,#000000,0.1', id: shadow.id }],
  };
  return { figma, built, data, ids: { white: white.id, brand: brand.id } };
}
const opacities = (n: N) => (n.fills as Array<{ opacity: number }>).map((p) => p.opacity);

describe('figma/bind.js', () => {
  it('binds exact matches, keeps every paint opacity, and reports coverage', async () => {
    const { figma, built, data, ids } = await setup();
    built.button.fills = [
      ...built.button.fills,
      { type: 'SOLID', color: { r: 0x12 / 255, g: 0x34 / 255, b: 0x56 / 255 }, opacity: 1 },
    ]; // #123456
    const out = await runScript(figma, 'figma/bind.js', data);
    expect(out.fills).toEqual([3 + 1 - 0, 5]); // box: 2 white, button: green + #123456 (unmatched), text: white
    expect(opacities(built.box)).toEqual([1, 0.05]); // the 5% layer is bound and keeps its transparency
    const boxFill = built.box.fills[1] as { boundVariables: { color: { id: string } } };
    expect(boxFill.boundVariables.color.id).toBe(ids.white);
    expect(out.unmatched).toEqual(['#123456']);
    expect(out.spacing).toEqual([5, 5]);
    expect(built.box.boundVariables.itemSpacing).toBeDefined();
    expect(built.box.boundVariables.paddingLeft).toBeDefined();
    expect(out.radius).toEqual([1, 1]);
    expect(built.box.boundVariables.topLeftRadius).toBeDefined();
    expect(out.text).toEqual([1, 1]);
    expect(built.text.textStyleId).not.toBe('');
    expect(out.effects).toEqual([1, 1]);
  });
  it('is idempotent', async () => {
    const { figma, data } = await setup();
    const a = await runScript(figma, 'figma/bind.js', data);
    const b = await runScript(figma, 'figma/bind.js', data);
    expect(b).toEqual(a);
  });
  it('never applies a text style whose line height differs, or a value that is only near', async () => {
    const { figma, built, data } = await setup();
    built.text.lineHeight = { unit: 'PIXELS', value: 22 };
    built.box.itemSpacing = 8.5;
    const out = await runScript(figma, 'figma/bind.js', data);
    expect(out.text).toEqual([0, 1]);
    expect(built.text.textStyleId).toBe('');
    expect(built.box.boundVariables.itemSpacing).toBeUndefined();
    expect(built.text.fontSize).toBe(14);
  });
  it('links the role that fits the use, and rounding noise to its step', async () => {
    const { figma, built, data, ids } = await setup();
    built.box.itemSpacing = 7.98;
    const text = ids.brand; // any other variable: here it stands for a text role
    await runScript(figma, 'figma/bind.js', {
      ...data,
      colors: [{ hex: '#ffffff', use: 'text', id: text }, ...data.colors],
    });
    const idOf = (n: N) =>
      (n.fills[0] as { boundVariables: { color: { id: string } } }).boundVariables.color.id;
    expect(idOf(built.text)).toBe(text);
    expect(idOf(built.box)).toBe(ids.white);
    expect(built.box.boundVariables.itemSpacing).toBeDefined();
  });
  it('gives a text in another spelling of the font the real one', async () => {
    const { figma, built, data } = await setup();
    built.text.fontName = { family: '__Inter_a1b2c3', style: 'Normal' };
    const out = await runScript(figma, 'figma/bind.js', {
      ...data,
      text: [...data.text, { ...data.text[0]!, family: '__Inter_a1b2c3', style: 'Normal' }],
    });
    expect(out.text).toEqual([1, 1]);
    expect(built.text.fontName).toEqual({ family: 'Inter', style: 'Regular' });
  });
  it('skips a text whose font cannot be loaded', async () => {
    const figma = mockFigma({ fonts: [{ family: 'Inter', style: 'Regular' }] });
    const built = buildFrame(figma);
    built.text.fontName = { family: 'Instrument Serif', style: 'Regular' };
    const style = figma.createTextStyle();
    const out = await runScript(figma, 'figma/bind.js', {
      mode: 'bind',
      runId: 'r',
      areaKey: 'area:a1',
      frameIds: [built.frame.id],
      near: 0.05,
      colors: [],
      space: [],
      radius: [],
      shadows: [],
      text: [
        {
          ...{ family: 'Instrument Serif', style: 'Regular', size: 14, lh: 20, ls: 0, id: style.id },
          font: { family: 'Instrument Serif', style: 'Regular' },
        },
      ],
    });
    expect(out.text).toEqual([0, 1]);
  });
});
