import { describe, expect, it } from 'vitest';
import { sitemapLayout } from '../../src/structure/sitemap-layout.js';

describe('sitemapLayout', () => {
  it('puts Home on top and one column per area, indented by path depth inside the area', () => {
    const bp = {
      areas: [
        { id: 'a1', name: 'Home', routes: ['h'] },
        { id: 'a2', name: 'Shop', routes: ['s', 'p', 'v'] },
      ],
    };
    const info = (id: string) =>
      ({
        h: {
          path: '/',
          title: 'Home',
          code: '1.01',
          templateCount: 1,
          inNav: false,
          role: 'home',
          link: '1:1',
        },
        s: {
          path: '/shop',
          title: 'Shop',
          code: '2.01',
          templateCount: 1,
          inNav: true,
          role: 'listing',
          link: '1:2',
        },
        p: {
          path: '/shop/:item',
          title: 'Lamp',
          code: '2.02',
          templateCount: 40,
          inNav: false,
          role: 'product',
          link: null,
        },
        v: {
          path: '/shop/:item/reviews',
          title: 'Reviews',
          code: '2.03',
          templateCount: 1,
          inNav: false,
          role: 'content',
          link: null,
        },
      })[id]!;
    const out = sitemapLayout(bp, info);
    expect(out.home.code).toBe('1.01');
    expect(out.columns).toHaveLength(1);
    expect(out.columns[0]!.cards.map((c) => [c.code, c.indent, c.badge, c.nav])).toEqual([
      ['2.01', 0, '', true],
      ['2.02', 1, '×40', false],
      ['2.03', 2, '', false],
    ]);
  });
});
