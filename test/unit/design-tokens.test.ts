import { describe, expect, it } from 'vitest';
import { RunConfigSchema } from '../../src/config/schema.js';
import { cssToName, deriveTokens } from '../../src/design/tokens.js';
import { mergeProfiles, TokenSetSchema, type Profile } from '../../src/design/types.js';

const defaults = RunConfigSchema.shape.design.parse({});
const p: Profile = {
  frames: 1,
  nodes: 100,
  colors: [
    { hex: '#ffffff', n: 268, text: 40, fill: 220, stroke: 8, control: 30 },
    { hex: '#00c685', n: 21, text: 2, fill: 19, stroke: 0, control: 15 },
    { hex: '#99a1af', n: 20, text: 20, fill: 0, stroke: 0, control: 0 },
    { hex: '#0a1a14', n: 7, text: 0, fill: 7, stroke: 0, control: 0 },
    { hex: '#123456', n: 1, text: 0, fill: 1, stroke: 0, control: 0 },
  ],
  type: [
    { family: 'Inter', style: 'Regular', size: 14, lh: 20, ls: 0, n: 32, role: 'body', installed: true },
    { family: 'Inter', style: 'Regular', size: 16, lh: 24, ls: 0, n: 11, role: 'body', installed: true },
    {
      family: 'Instrument Serif',
      style: 'Regular',
      size: 72,
      lh: 72,
      ls: -1.44,
      n: 3,
      role: 'h1',
      installed: false,
    },
  ],
  space: [
    { v: 8, n: 43 },
    { v: 24, n: 81 },
    { v: 3, n: 1 },
  ],
  radius: [
    { v: 9999, n: 57 },
    { v: 12, n: 35 },
    { v: 4, n: 24 },
  ],
  shadows: [],
};

describe('deriveTokens', () => {
  it('names colours from CSS variables first, then by role', () => {
    const t = deriveTokens(p, [{ name: '--color-brand', value: '#00c685' }], defaults);
    expect(t.colors.find((c) => c.hex === '#00c685')).toMatchObject({
      name: 'color/brand',
      css: '--color-brand',
    });
    expect(t.colors.find((c) => c.hex === '#ffffff')!.name).toBe('text/primary');
    expect(t.colors.find((c) => c.hex === '#99a1af')!.name).toBe('text/secondary');
    expect(t.colors.find((c) => c.hex === '#0a1a14')!.name).toBe('surface/default');
    expect(t.colors.find((c) => c.hex === '#123456')).toBeUndefined(); // used once, no CSS name
  });
  it('ranks body sizes and keeps a missing font in the set', () => {
    const t = deriveTokens(p, [], defaults);
    expect(t.text.map((s) => s.name)).toEqual(['heading/h1', 'body/lg', 'body/md']);
    expect(t.text[0]!.installed).toBe(false);
  });
  it('names radii and spacing; a value used once is dropped', () => {
    const t = deriveTokens(p, [], defaults);
    expect(t.radius.map((r) => r.name)).toEqual(['radius/sm', 'radius/md', 'radius/full']);
    expect(t.space.map((s) => s.name)).toEqual(['space/8', 'space/24']);
  });
  it('uses a CSS name for a length only when one variable has that value', () => {
    const one = deriveTokens(p, [{ name: '--radius-card', value: '12px' }], defaults);
    expect(one.radius.find((r) => r.v === 12)).toMatchObject({ name: 'radius/card', css: '--radius-card' });
    const two = deriveTokens(
      p,
      [
        { name: '--radius-card', value: '12px' },
        { name: '--radius-panel', value: '12px' },
      ],
      defaults,
    );
    expect(two.radius.find((r) => r.v === 12)!.name).toBe('radius/md');
  });
  it('rejects unsafe CSS names and is deterministic', () => {
    expect(cssToName('--color-<script>')).toBeNull();
    expect(cssToName('--Color-Brand-2')).toBe('color/brand/2');
    const t = deriveTokens(p, [{ name: '--color-<script>', value: '#00c685' }], defaults);
    expect(t.colors.find((c) => c.hex === '#00c685')!.name).toBe('brand/primary');
    expect(deriveTokens(p, [], defaults)).toEqual(deriveTokens(p, [], defaults));
  });
  it('produces a valid set and respects limits', () => {
    const t = deriveTokens(p, [], { ...defaults, maxColors: 2 });
    expect(t.colors).toHaveLength(2);
    expect(TokenSetSchema.safeParse(t).success).toBe(true);
    const dup = structuredClone(t);
    dup.colors[1]!.name = dup.colors[0]!.name;
    expect(TokenSetSchema.safeParse(dup).success).toBe(false);
  });
});

describe('mergeProfiles', () => {
  it('sums counts per value', () => {
    const m = mergeProfiles([p, p]);
    expect(m.frames).toBe(2);
    expect(m.colors.find((c) => c.hex === '#ffffff')).toMatchObject({ n: 536, fill: 440 });
    expect(m.space.find((s) => s.v === 8)!.n).toBe(86);
  });
});
