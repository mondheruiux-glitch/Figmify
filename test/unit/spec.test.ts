import { describe, expect, it } from 'vitest';
import type { ScreenFacts } from '../../src/capture/page-screen-facts.js';
import {
  describeSteps,
  frameName,
  hotspotsFor,
  specRows,
  type SpecContext,
} from '../../src/structure/spec.js';

const facts: ScreenFacts = {
  docW: 1440,
  docH: 3000,
  links: [
    { href: 'https://s.test/pricing', x: 100, y: 20, w: 80, h: 24, region: 'nav' },
    { href: 'https://s.test/pricing', x: 100, y: 20, w: 80, h: 24, region: 'nav' },
    { href: 'https://s.test/pricing?utm=1', x: 600, y: 500, w: 200, h: 48, region: 'main' },
    { href: 'https://other.test/', x: 0, y: 2900, w: 50, h: 20, region: 'footer' },
  ],
  headings: [
    { level: 1, text: 'Lamps for every desk' },
    { level: 2, text: 'Why brass' },
  ],
  landmarks: ['header', 'nav', 'main', 'footer'],
  forms: [{ fields: 2, types: ['email', 'submit'], required: 1 }],
  fonts: [
    { family: 'Inter', share: 0.8 },
    { family: 'Fraunces', share: 0.2 },
  ],
  colors: [
    { hex: '#111111', share: 0.6 },
    { hex: '#ffffff', share: 0.3 },
  ],
  images: 4,
  imagesNoAlt: 1,
  buttons: 3,
  cssVars: [],
};
const target = (href: string) => (new URL(href).pathname === '/pricing' ? '9:1' : null);

const ctx: SpecContext = {
  code: '1.01',
  title: 'Home',
  url: 'https://s.test/',
  area: 'Home',
  role: 'home',
  template: '/',
  templateCount: 1,
  templateCaptured: 1,
  sizes: ['Desktop 1440', 'Mobile 390'],
  breakpoints: [768, 1024],
  states: [{ name: 'Menu open', nodeId: '5:5' }],
  inbound: [{ code: '2.01', title: 'Pricing', nodeId: '7:7', via: 'nav' }],
  outbound: [{ code: '2.01', title: 'Pricing', nodeId: '7:7', via: 'cta' }],
  facts,
  capturedAt: '2026-12-18',
  incomplete: { placeholders: 1, skeletons: 0, hiddenContent: 0 },
  flattened: 2,
  note: 'Hero video autoplays',
  status: 'Captured · as built',
};

describe('spec', () => {
  it('names frames with code, title, size and state', () => {
    expect(frameName('2.03', 'Product', 'Desktop 1440', '')).toBe('2.03 Product / Desktop 1440 / Default');
    expect(frameName('2.03', 'Product', 'Mobile 390', 'Menu open')).toBe(
      '2.03 Product / Mobile 390 / Menu open',
    );
  });

  it('turns link rects into deduplicated hotspots scaled to the frame', () => {
    expect(hotspotsFor(facts, 720, target, 40)).toEqual([
      { x: 50, y: 10, w: 40, h: 12, to: '9:1', label: '/pricing' },
      { x: 300, y: 250, w: 100, h: 24, to: '9:1', label: '/pricing' },
    ]);
    expect(hotspotsFor({ ...facts, docW: 2000 }, 2000, target, 40)[0]).toMatchObject({ x: 100, y: 20 });
    expect(hotspotsFor(facts, 1440, target, 1)).toHaveLength(1);
  });

  it('builds the spec rows a developer needs', () => {
    const rows = specRows(ctx);
    const get = (l: string) => rows.find((r) => r.label === l)!;
    expect(rows.map((r) => r.label)).toEqual([
      'What is this screen',
      'URL',
      'Area and role',
      'Template',
      'Sizes',
      'States',
      'Reached from',
      'Leads to',
      'Breakpoints',
      'Forms',
      'Headings',
      'Fonts',
      'Colors',
      'Accessibility',
      'Dev note',
      'Capture',
    ]);
    expect(get('URL')).toEqual({
      label: 'URL',
      lines: [{ text: 'https://s.test/', link: { type: 'URL', value: 'https://s.test/' } }],
    });
    expect(get('Reached from')).toEqual({
      label: 'Reached from',
      lines: [{ text: '2.01 Pricing · header nav', link: { type: 'NODE', value: '7:7' } }],
    });
    expect(get('Leads to')).toMatchObject({ lines: [{ text: '2.01 Pricing · button' }] });
    expect(get('Colors')).toEqual({ label: 'Colors', swatches: ['#111111', '#ffffff'] });
    expect(get('Accessibility')).toEqual({
      label: 'Accessibility',
      lines: [{ text: '1 of 4 images without alt text' }, { text: 'Landmarks: header, nav, main, footer' }],
    });
    expect(get('Capture')).toMatchObject({
      lines: [
        { text: 'Captured · as built · 2026-12-18' },
        { text: expect.stringContaining('1 empty blocks') },
        { text: '2 decorative blocks are flat images, not layers' },
      ],
    });
  });

  it('leaves out rows with nothing to say', () => {
    const rows = specRows({
      code: '1.01',
      title: 'Home',
      url: 'https://s.test/',
      area: 'Home',
      role: 'home',
      template: '/',
      templateCount: 1,
      templateCaptured: 1,
      sizes: ['Desktop 1440'],
      breakpoints: null,
      states: [],
      inbound: [],
      outbound: [],
      facts: null,
      capturedAt: '2026-12-18',
      incomplete: null,
      note: null,
      status: 'S',
    });
    expect(rows.map((r) => r.label)).toEqual([
      'What is this screen',
      'URL',
      'Area and role',
      'Template',
      'Sizes',
      'Capture',
    ]);
  });

  it('describes interaction steps by locator name only', () => {
    expect(
      describeSteps([{ click: { role: 'button', name: 'Menu', exact: true } }, { press: 'Escape' }]),
    ).toBe("click 'Menu' → press Escape");
  });

  it('says what the screen is, from its role and what it contains', () => {
    const rows = specRows({ ...ctx, role: 'pricing' });
    const lead = rows.find((r) => r.label === 'What is this screen') as { lines: Array<{ text: string }> };
    expect(lead.lines[0]!.text).toMatch(/^Pricing page\./);
    const text = lead.lines.map((l) => l.text).join('\n');
    expect(text).toContain('Headline: “Lamps for every desk”');
    expect(text).toContain('Sections: Why brass');
    expect(text).toContain('Contains: 1 form, 3 buttons, 4 images, 4 links');
  });

  it('cuts long headings at a word, not mid-word', () => {
    const long = 'Powering communities with real-time transparency and trust for everyone';
    const rows = specRows({ ...ctx, facts: { ...facts, headings: [{ level: 2, text: long }] } });
    const lead = rows.find((r) => r.label === 'What is this screen') as { lines: Array<{ text: string }> };
    const sections = lead.lines.find((l) => l.text.startsWith('Sections:'))!.text;
    expect(sections).toBe('Sections: Powering communities with real-time…');
  });

  it('shows how much of the screen is linked to design tokens, with a link to the sheet', () => {
    const rows = specRows({ ...ctx, design: { bound: 92, total: 100, sheet: '5:9' } });
    const row = rows.find((r) => r.label === 'Design tokens') as {
      lines: Array<{ text: string; link?: unknown }>;
    };
    expect(row.lines[0]!.text).toContain('92%');
    expect(row.lines[1]).toMatchObject({ link: { type: 'NODE', value: '5:9' } });
    expect(specRows(ctx).some((r) => r.label === 'Design tokens')).toBe(false);
    expect(
      specRows({ ...ctx, design: { bound: 0, total: 0, sheet: null } }).some(
        (r) => r.label === 'Design tokens',
      ),
    ).toBe(false);
  });

  it('lists the kit sets a page uses, and nothing when it uses none', () => {
    const row = specRows({ ...ctx, kit: ['Button', 'Navigation / Item'] }).find(
      (r) => r.label === 'UI kit',
    ) as {
      lines: Array<{ text: string }>;
    };
    expect(row.lines[0]!.text).toBe('Uses Button, Navigation / Item. See the Components page.');
    expect(specRows(ctx).some((r) => r.label === 'UI kit')).toBe(false);
    const many = specRows({ ...ctx, kit: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] }).find(
      (r) => r.label === 'UI kit',
    ) as {
      lines: Array<{ text: string }>;
    };
    expect(many.lines[0]!.text).toContain('and 2 more');
  });
});
