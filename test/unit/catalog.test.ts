import { describe, expect, it } from 'vitest';
import { CATALOG, entryFor, keyOf } from '../../src/design/catalog.js';
import { LEVELS } from '../../src/design/kit-types.js';

describe('catalog', () => {
  it('ranks atoms before molecules before organisms', () => {
    const ranks = LEVELS.map((l) => CATALOG.filter((c) => c.level === l).map((c) => c.rank));
    expect(Math.max(...ranks[0]!)).toBeLessThan(Math.min(...ranks[1]!));
    expect(Math.max(...ranks[1]!)).toBeLessThan(Math.min(...ranks[2]!));
  });

  it('knows a component by what it is and holds', () => {
    expect(entryFor('button', {}).name).toBe('Button');
    expect(entryFor('button', { iconOnly: true }).name).toBe('Icon button');
    expect(entryFor('nav-item', {}).name).toBe('Nav item');
    expect(entryFor('nav-item', { inPages: true }).name).toBe('Page number');
    expect(entryFor('card', { hasPrice: true }).name).toBe('Card / Product');
    expect(entryFor('navbar', {}).name).toBe('Header');
  });

  it('has a filled, different text for each entry, and one key', () => {
    for (const c of CATALOG)
      for (const t of [c.purpose, c.use, c.avoid, c.behavior]) expect(t, c.name).toMatch(/^[A-Z].{5,}\.$/);
    expect(new Set(CATALOG.map((c) => c.purpose)).size).toBe(CATALOG.length);
    expect(new Set(CATALOG.map((c) => keyOf(c.name))).size).toBe(CATALOG.length);
  });
});
