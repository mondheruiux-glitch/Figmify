import { describe, expect, it } from 'vitest';
import { CATALOG, SECTIONS, entryFor } from '../../src/design/catalog.js';

describe('catalog', () => {
  it('has the nine sections in order', () => {
    expect(SECTIONS.map((s) => s.id)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09']);
    expect(SECTIONS[1]!.title).toBe('Buttons & Actions');
  });
  it('names buttons by emphasis, icon and danger', () => {
    expect(entryFor('button', { emphasis: 'high' }).name).toBe('Button / Primary');
    expect(entryFor('button', { emphasis: 'medium' }).name).toBe('Button / Secondary');
    expect(entryFor('button', { emphasis: 'low' }).name).toBe('Button / Tertiary');
    expect(entryFor('button', { emphasis: 'none' }).name).toBe('Button / Text');
    expect(entryFor('button', { iconOnly: true }).name).toBe('Button / Icon');
    expect(entryFor('button', { destructive: true, emphasis: 'high' }).name).toBe('Button / Destructive');
    expect(entryFor('button', {}).name).toBe('Button / Secondary');
  });
  it('names inputs by subtype and cards by content', () => {
    expect(entryFor('input', { inputType: 'search' }).name).toBe('Input / Search');
    expect(entryFor('input', { inputType: 'password' }).name).toBe('Input / Password');
    expect(entryFor('input', { inputType: 'date' }).name).toBe('Input / Date');
    expect(entryFor('input', {}).name).toBe('Input / Text');
    expect(entryFor('card', { hasPrice: true, hasImage: true }).name).toBe('Card / Product');
    expect(entryFor('card', { hasAvatar: true }).name).toBe('Card / Profile');
    expect(entryFor('card', { hasNumber: true }).name).toBe('Card / Statistics');
    expect(entryFor('card', { hasImage: true }).name).toBe('Card / Image');
    expect(entryFor('card', { hasIcon: true }).name).toBe('Card / Feature');
    expect(entryFor('card', {}).name).toBe('Card / Content');
  });
  it('lists every requested component once, each in one section', () => {
    const names = CATALOG.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of [
      'Input / Date',
      'Navigation / Breadcrumbs',
      'Table',
      'Toast',
      'Modal / Confirmation',
      'Accordion',
      'Form / Helper text',
      'Form / Error message',
      'Tooltip',
      'Skeleton',
    ])
      expect(names).toContain(n);
  });
  it('every entry has distinct, filled doc text', () => {
    const seen = new Set<string>();
    for (const c of CATALOG) {
      for (const t of [c.purpose, c.usage, c.behavior]) expect(t.length).toBeGreaterThan(10);
      expect(c.expectedStates.length).toBeGreaterThan(0);
      expect(seen.has(c.purpose)).toBe(false);
      seen.add(c.purpose);
    }
  });
  it('unknown shapes land in the website-specific section', () => {
    expect(entryFor('footer', {}).section).toBe('04');
    const e = entryFor('tab', {});
    expect(e.name).toBe('Navigation / Tabs');
  });
});
