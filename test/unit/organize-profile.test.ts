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
});
