import { describe, expect, it } from 'vitest';
import { ProfileSchema } from '../../src/design/types.js';
import { buildFrame } from './design-fixture.js';
import { mockFigma, runScript } from './figma-mock.js';

describe('figma/profile.js', () => {
  it('counts the values layers use, normalised for binding', async () => {
    const figma = mockFigma();
    const { frame } = buildFrame(figma);
    const out = await runScript(figma, 'figma/profile.js', {
      mode: 'profile',
      runId: 'r',
      frameIds: [frame.id],
    });
    expect(ProfileSchema.safeParse(out).success).toBe(true);
    expect(out.colors.find((c: { hex: string }) => c.hex === '#ffffff')).toMatchObject({
      n: 3,
      fill: 2,
      text: 1,
    });
    expect(out.colors.find((c: { hex: string }) => c.hex === '#00c685')).toMatchObject({
      n: 1,
      fill: 1,
      control: 1,
    });
    expect(out.type[0]).toMatchObject({
      family: 'Inter',
      style: 'Regular',
      size: 14,
      lh: 20,
      role: 'button',
      installed: true,
    });
    expect(out.space).toEqual(
      expect.arrayContaining([
        { v: 8, n: 1 },
        { v: 24, n: 4 },
      ]),
    );
    expect(out.radius).toContainEqual({ v: 9999, n: 1 }); // pills are one value
    expect(out.shadows[0]).toMatchObject({ y: 4, blur: 12, hex: '#000000', alpha: 0.1, n: 1 });
  });
  it('ignores lmcap hotspot frames and unknown ids', async () => {
    const figma = mockFigma();
    const { frame } = buildFrame(figma);
    const spot = figma.createFrame();
    spot.setSharedPluginData('lmcap', 'hotspot', 'r');
    spot.fills = [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, opacity: 1 }];
    frame.appendChild(spot);
    const out = await runScript(figma, 'figma/profile.js', {
      mode: 'profile',
      runId: 'r',
      frameIds: [frame.id, '9:9'],
    });
    expect(out.frames).toBe(1);
    expect(out.colors.find((c: { hex: string }) => c.hex === '#ff0000')).toBeUndefined();
  });
  it('knows a font by the names web-font loaders give it, and offers a substitute for one Figma lacks', async () => {
    const figma = mockFigma({
      fonts: [
        ['Inter', 'Regular', 'Medium', 'Semi Bold', 'Bold', 'Bold Italic'],
        ['Geist', 'Regular', 'SemiBold'],
        ['Geist Mono', 'Regular'],
        ['Plus Jakarta Sans', 'Regular', 'SemiBold'],
      ].flatMap(([family, ...styles]) => styles.map((style) => ({ family: family!, style }))),
    });
    const cases: Array<[string, string, string | null, string]> = [
      ['Inter', 'Semi Bold', 'Inter', 'Semi Bold'],
      ['Inter', 'SemiBold', 'Inter', 'Semi Bold'],
      ['__Inter_a1b2c3', '600', 'Inter', 'Semi Bold'],
      ['__Inter_Fallback_a1b2c3', 'Regular', 'Inter', 'Regular'],
      ['Inter Variable', 'Bold Italic', 'Inter', 'Bold Italic'],
      ['Geist Fallback', 'Semi Bold', 'Geist', 'SemiBold'],
      ['geistSans', 'Regular', 'Geist', 'Regular'],
      ['__geistMono_1e4310', 'Normal', 'Geist Mono', 'Regular'],
      ['plus-jakarta-sans', 'Demi Bold', 'Plus Jakarta Sans', 'SemiBold'],
      ['PlusJakartaSans', 'Regular', 'Plus Jakarta Sans', 'Regular'],
      ['Site Sans', 'SemiBold', null, 'Semi Bold'], // not in Figma
      ['Geist Mono', 'Bold', null, 'Regular'], // the family is there, the weight is not
    ];
    const { frame } = buildFrame(figma);
    cases.forEach(([family, style], i) => {
      const t = figma.createText();
      t.fontName = { family, style };
      t.fontSize = 100 + i;
      t.lineHeight = { unit: 'AUTO' };
      t.letterSpacing = { unit: 'PIXELS', value: 0 };
      frame.appendChild(t);
    });
    const out = ProfileSchema.parse(
      await runScript(figma, 'figma/profile.js', { mode: 'profile', runId: 'r', frameIds: [frame.id] }),
    );
    cases.forEach(([family, , real, style], i) => {
      const t = out.type.find((x) => x.size === 100 + i)!;
      expect([family, t.installed, t.font!.style]).toEqual([family, real !== null, style]);
      if (real) expect(t.font!.family).toBe(real);
    });
    expect(out.type.find((x) => x.size === 110)!.font!.family).toBe('Inter');
  });
  it('tells icons, buttons and the text on them apart, and reads a shadow in two layers as one', async () => {
    const figma = mockFigma();
    const { frame, box } = buildFrame(figma);
    const icon = figma.createVector();
    icon.fills = [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }];
    frame.appendChild(icon);
    const layer = box.effects as object[];
    box.effects = [...layer, { ...layer[0], radius: 4 }];
    const out = await runScript(figma, 'figma/profile.js', {
      mode: 'profile',
      runId: 'r',
      frameIds: [frame.id],
    });
    const of = (hex: string) => out.colors.find((c: { hex: string }) => c.hex === hex);
    expect(of('#ff0000')).toMatchObject({ icon: 1, fill: 0 });
    expect(of('#00c685')).toMatchObject({ action: 1 });
    expect(of('#ffffff')).toMatchObject({ onAction: 1, action: 0 });
    expect(out.shadows).toHaveLength(1);
    expect(out.shadows[0]).toMatchObject({ blur: 12, more: [{ blur: 4 }] });
  });
});
