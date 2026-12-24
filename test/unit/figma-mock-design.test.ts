import { describe, expect, it } from 'vitest';
import { mockFigma, type N } from './figma-mock.js';

describe('figma mock: variables, styles, components', () => {
  it('binding resets paint opacity, missing fonts reject, styles overwrite text', async () => {
    const figma = mockFigma();
    const col = figma.variables.createVariableCollection('c');
    const v = figma.variables.createVariable('color/white', col, 'COLOR');
    const r = figma.createRectangle();
    r.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 0.05 }];
    const p = figma.variables.setBoundVariableForPaint(
      r.fills[0] as Record<string, unknown>,
      'color',
      v as { id: string },
    );
    expect(p.opacity).toBeCloseTo(0.05);
    r.fills = [p];
    expect((r.fills[0] as { opacity: number }).opacity).toBe(1);
    r.fills = [{ ...(r.fills[0] as object), opacity: 0.05 }];
    expect((r.fills[0] as { opacity: number }).opacity).toBe(0.05);
    await expect(figma.loadFontAsync({ family: 'Instrument Serif', style: 'Regular' })).rejects.toThrow();

    const st = figma.createTextStyle();
    st.fontSize = 20;
    const t = figma.createText();
    t.fontSize = 14;
    await t.setTextStyleIdAsync(st.id);
    expect(t.fontSize).toBe(20);
  });

  it('components copy the tree; instances keep their own text', () => {
    const figma = mockFigma();
    const page = figma.createPage();
    const btn = figma.createFrame();
    btn.name = 'Button';
    btn.resize(80, 30);
    const text = figma.createText();
    text.characters = 'Buy';
    btn.appendChild(text);
    page.appendChild(btn);
    const comp = figma.createComponentFromNode(btn);
    expect(comp.type).toBe('COMPONENT');
    expect(page.children).toEqual([comp]);
    const inst = comp.createInstance();
    (inst.children[0] as N).characters = 'Sell';
    expect((comp.children[0] as N).characters).toBe('Buy');
    expect(inst.mainComponent).toBe(comp);
  });
});
