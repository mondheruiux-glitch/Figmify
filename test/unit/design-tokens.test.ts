import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../src/design/contrast.js';
import { RunConfigSchema } from '../../src/config/schema.js';
import { deriveTokens, stepOf } from '../../src/design/tokens.js';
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

const color = (hex: string, use: Partial<Profile['colors'][number]>) => {
  const c = {
    hex,
    text: 0,
    fill: 0,
    stroke: 0,
    control: 0,
    icon: 0,
    action: 0,
    onAction: 0,
    area: 0,
    ...use,
  };
  return { ...c, n: c.text + c.fill + c.stroke + c.icon };
};
/** A light site with a blue brand, the way most sites look. */
const site: Profile = {
  ...p,
  colors: [
    color('#ffffff', { fill: 40, text: 12, onAction: 12, control: 12, area: 9_000_000 }),
    color('#111827', { text: 90, icon: 8 }),
    color('#6b7280', { text: 60, icon: 20 }),
    color('#9ca3af', { text: 10 }),
    color('#f3f4f6', { fill: 60, area: 400_000 }),
    color('#0f172a', { fill: 3, area: 900_000 }),
    color('#2563eb', { fill: 14, action: 12, control: 12, text: 9, area: 60_000 }),
    color('#e5e7eb', { stroke: 50 }),
    color('#d1d5db', { stroke: 9 }),
    color('#dc2626', { text: 3 }),
  ],
};
const role = (t: ReturnType<typeof deriveTokens>, name: string) => {
  const s = t.semantic.find((x) => x.name === name);
  return s && t.colors.find((c) => c.name === s.ref)!.hex;
};

describe('colour tokens', () => {
  const t = deriveTokens(site, [{ name: '--destructive', value: '#dc2626' }], defaults, [
    { base: '#2563eb', state: 'hover', use: 'fill', hex: '#1d4ed8' },
    { base: '#2563eb', state: 'focus', use: 'outline', hex: '#93c5fd' },
  ]);
  it('names primitives by hue and lightness, one name each', () => {
    expect(t.colors.find((c) => c.hex === '#ffffff')!.name).toBe('color/white');
    expect(t.colors.find((c) => c.hex === '#111827')!.name).toMatch(/^color\/neutral\/9\d\d$/);
    expect(t.colors.find((c) => c.hex === '#2563eb')!.name).toMatch(/^color\/blue\/\d+$/);
    for (const c of t.colors) expect(c.name).toMatch(/^color\/[a-z]+(\/\d+)?$/);
    expect(new Set(t.colors.map((c) => c.name)).size).toBe(t.colors.length);
  });
  it('gives roles by use: the same white is the page and the text on a button', () => {
    expect(role(t, 'surface/default')).toBe('#ffffff'); // covers the most, although grey is used more often
    expect(role(t, 'surface/subtle')).toBe('#f3f4f6');
    expect(role(t, 'surface/inverse')).toBe('#0f172a');
    expect(role(t, 'action/primary/default')).toBe('#2563eb');
    expect(role(t, 'text/on-action')).toBe('#ffffff');
    expect(role(t, 'text/primary')).toBe('#111827');
    expect(role(t, 'text/secondary')).toBe('#6b7280');
    expect(role(t, 'text/tertiary')).toBe('#9ca3af');
    expect(role(t, 'text/brand')).toBe('#2563eb');
    expect(role(t, 'border/default')).toBe('#e5e7eb');
    expect(role(t, 'border/strong')).toBe('#d1d5db');
    expect(role(t, 'icon/default')).toBe('#111827');
    expect(contrastRatio(role(t, 'text/primary')!, role(t, 'surface/default')!)).toBeGreaterThan(7);
  });
  it('takes hover and focus colours from the site, and a status only from its own variable name', () => {
    expect(role(t, 'action/primary/hover')).toBe('#1d4ed8');
    expect(role(t, 'border/focus')).toBe('#93c5fd');
    expect(role(t, 'text/danger')).toBe('#dc2626');
    expect(deriveTokens(site, [], defaults).semantic.some((s) => s.name.endsWith('/danger'))).toBe(false);
  });
  it('reads a dark site the other way round: lighter surfaces are raised', () => {
    const dark = deriveTokens(
      {
        ...p,
        colors: [
          color('#0a0a0a', { fill: 9, area: 9_000_000 }),
          color('#171717', { fill: 80, area: 900_000 }),
          color('#262626', { fill: 20, stroke: 70, area: 100_000 }),
          color('#ffffff', { text: 120, fill: 12, action: 10, control: 10 }),
          color('#a3a3a3', { text: 150 }),
          color('#22c55e', { fill: 16, action: 12, control: 14 }),
          color('#000000', { text: 22, onAction: 22, control: 22 }),
        ],
      },
      [],
      defaults,
    );
    expect(role(dark, 'surface/default')).toBe('#0a0a0a');
    expect(role(dark, 'surface/raised')).toBe('#171717');
    expect(role(dark, 'surface/overlay')).toBe('#262626');
    expect(role(dark, 'text/primary')).toBe('#ffffff'); // grey is used more, white is the strongest
    expect(role(dark, 'text/on-action')).toBe('#000000');
    expect(role(dark, 'action/primary/default')).toBe('#22c55e');
    expect(role(dark, 'action/secondary/default')).toBe('#ffffff');
  });
  it('keeps the name the site gives a colour, and drops an unsafe one', () => {
    expect(t.colors.find((c) => c.hex === '#dc2626')!.css).toBe('--destructive');
    const bad = deriveTokens(site, [{ name: '--color-<script>', value: '#dc2626' }], defaults);
    expect(JSON.stringify(bad)).not.toContain('script');
  });
  it('leaves out a colour used once, unless a control uses it or the site declares it', () => {
    expect(deriveTokens(p, [], defaults).colors.some((c) => c.hex === '#123456')).toBe(false);
    const declared = deriveTokens(p, [{ name: '--ink', value: '#123456' }], defaults);
    expect(declared.colors.some((c) => c.hex === '#123456')).toBe(true);
  });
  it('gives two near colours two steps', () => {
    const near = deriveTokens(
      { ...p, colors: ['#f9fafb', '#f8f9fa', '#f7f8f9'].map((h) => color(h, { fill: 5 })) },
      [],
      defaults,
    );
    expect(near.colors.map((c) => c.name)).toEqual([
      'color/neutral/50',
      'color/neutral/60',
      'color/neutral/70',
    ]);
  });
  it('is valid, repeatable and respects the limit', () => {
    expect(TokenSetSchema.safeParse(t).success).toBe(true);
    expect(deriveTokens(site, [], defaults)).toEqual(deriveTokens(site, [], defaults));
    expect(deriveTokens(p, [], { ...defaults, maxColors: 2 }).colors).toHaveLength(2);
    const dup = structuredClone(t);
    dup.semantic[0]!.name = dup.colors[0]!.name;
    expect(TokenSetSchema.safeParse(dup).success).toBe(false);
    const lost = structuredClone(t);
    lost.semantic[0]!.ref = 'color/none';
    expect(TokenSetSchema.safeParse(lost).success).toBe(false);
  });
  it('still reads a set saved before there were roles', () => {
    const { semantic: _s, raw: _r, ...old } = t;
    expect(TokenSetSchema.parse(old).semantic).toEqual([]);
  });
});

describe('text styles', () => {
  const type = (style: string, size: number, n: number, role = 'body', more = {}) => ({
    family: 'Inter',
    style,
    size,
    lh: size + 8,
    ls: 0,
    n,
    role,
    installed: true,
    ...more,
  });
  const names = (list: Profile['type']) =>
    deriveTokens({ ...p, type: list }, [], defaults).text.map((t) => `${t.name} ${t.size}`);
  it('sorts them into six groups; md is the most used size', () => {
    expect(
      names([
        type('Bold', 56, 2, 'h1'),
        type('Bold', 32, 6, 'h2'),
        type('Semi Bold', 24, 3, 'h3'),
        type('Semi Bold', 18, 4, 'h4'),
        type('Regular', 18, 5),
        type('Regular', 16, 80),
        type('Regular', 14, 30),
        type('Medium', 14, 22, 'button'),
        type('Regular', 12, 9),
      ]),
    ).toEqual([
      'display/md 56',
      'heading/md 32',
      'heading/sm 24',
      'title/md 18',
      'body/lg 18',
      'body/md 16',
      'body/sm 14',
      'label/md 14',
      'caption/md 12',
    ]);
  });
  it('says what differs when the size is the same', () => {
    expect(
      names([type('Regular', 16, 80), type('SemiBold', 16, 9), type('Regular', 16, 5, 'body', { lh: 20 })]),
    ).toEqual(['body/md 16', 'body/md-semibold 16', 'body/md-tight 16']);
  });
  it('makes one style of two spellings of a font, and remembers both', () => {
    const font = { family: 'Inter', style: 'Semi Bold' };
    const t = deriveTokens(
      {
        ...p,
        type: [
          type('SemiBold', 16, 4, 'body', { family: '__Inter_a1b2c3', font }),
          type('Semi Bold', 16, 9, 'body', { font }),
        ],
      },
      [],
      defaults,
    ).text;
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ ...font, n: 13, from: [{ family: '__Inter_a1b2c3', style: 'SemiBold' }] });
  });
  it('keeps the name of a font Figma does not have, next to its substitute', () => {
    const font = { family: 'Inter', style: 'Bold' };
    const t = deriveTokens(
      { ...p, type: [type('Bold', 48, 3, 'h1', { family: 'Site Sans', installed: false, font })] },
      [],
      defaults,
    ).text;
    expect(t[0]).toMatchObject({ family: 'Site Sans', installed: false, substitute: font });
  });
});

describe('spacing and radius', () => {
  const space = [
    { v: 16, n: 40 },
    { v: 15.98, n: 6 },
    { v: 8, n: 30 },
    { v: 24, n: 20 },
    { v: 8.94, n: 12 },
    { v: 3.25, n: 9 },
    { v: 13, n: 2 },
    { v: 6, n: 14 },
  ];
  it('has no fraction: rounding noise joins its step, the rest stays raw and is counted', () => {
    const t = deriveTokens({ ...p, space }, [], defaults);
    expect(t.space.map((s) => [s.name, s.n])).toEqual([
      ['space/6', 14], // off the scale of 4, but used often
      ['space/8', 30],
      ['space/16', 46],
      ['space/24', 20],
    ]);
    expect(t.raw!.space).toBe(12 + 9 + 2);
  });
  it('keeps a fraction the site declares', () => {
    const t = deriveTokens({ ...p, space }, [{ name: '--gap-tight', value: '3.25px' }], defaults);
    expect(t.space[0]).toMatchObject({ name: 'space/3_25', v: 3.25, css: '--gap-tight' });
  });
  it('does not take a font size for a spacing name', () => {
    const t = deriveTokens({ ...p, space }, [{ name: '--text-base', value: '16px' }], defaults);
    expect(t.space.find((s) => s.v === 16)!.css).toBeUndefined();
  });
  it('finds the step of the site', () => {
    expect(stepOf(space)).toBe(4);
    expect(stepOf([5, 10, 15, 25].map((v) => ({ v, n: 5 })))).toBe(5);
    expect(stepOf([])).toBe(1);
  });
  it('names radii from none to full', () => {
    const t = deriveTokens(p, [{ name: '--radius-card', value: '12px' }], defaults);
    expect(t.radius.map((r) => [r.name, r.v])).toEqual([
      ['radius/none', 0],
      ['radius/sm', 4],
      ['radius/md', 12],
      ['radius/full', 9999],
    ]);
    expect(t.radius[2]!.css).toBe('--radius-card');
    expect(deriveTokens({ ...p, radius: [] }, [], defaults).radius).toEqual([]);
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
