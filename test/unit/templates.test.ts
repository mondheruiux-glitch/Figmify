import { describe, expect, it } from 'vitest';
import {
  alike,
  assignTemplates,
  groupPages,
  menuPages,
  oneOfPattern,
  templateOf,
} from '../../src/url/templates.js';

describe('templateOf', () => {
  it.each([
    ['https://a.test/users/123', '/users/:num'],
    ['https://a.test/o/3f2b8c1e-1d2a-4b3c-9d8e-7f6a5b4c3d2e/edit', '/o/:uuid/edit'],
    ['https://a.test/blog/2024-05-01/x', '/blog/:date/x'],
    ['https://a.test/p/a-very-long-product-slug-name-here', '/p/:slug'],
    ['https://a.test/search?q=x&page=2', '/search?page&q'],
    ['https://a.test/', '/'],
  ])('%s → %s', (url, t) => expect(templateOf(url)).toBe(t));
});

describe('assignTemplates', () => {
  it('collapses wide sibling sets into one template, keeps top-level pages apart', () => {
    const posts = Array.from({ length: 9 }, (_, i) => `https://a.test/blog/post-${i}`);
    const top = Array.from({ length: 9 }, (_, i) => `https://a.test/page${i}`);
    const t = assignTemplates([...posts, ...top, 'https://a.test/blog'], 8);
    expect(new Set(posts.map((u) => t.get(u)))).toEqual(new Set(['/blog/:item']));
    expect(t.get('https://a.test/page1')).toBe('/page1');
    expect(t.get('https://a.test/blog')).toBe('/blog');
  });

  it('gives hash views their own templates and collapses wide hash collections', () => {
    const cats = Array.from({ length: 9 }, (_, i) => `https://s.test/#explore/c${i}`);
    const t = assignTemplates(['https://s.test/', 'https://s.test/#live-tv', ...cats], 8);
    expect(t.get('https://s.test/')).toBe('/');
    expect(t.get('https://s.test/#live-tv')).toBe('/#live-tv');
    expect(t.get(cats[0]!)).toBe('/#explore/:item');
  });

  it('leaves small sibling sets alone', () => {
    const t = assignTemplates(['https://a.test/docs/a', 'https://a.test/docs/b'], 8);
    expect(t.get('https://a.test/docs/a')).toBe('/docs/a');
  });
});

describe('groupPages', () => {
  const at = (path: string, layout?: string[]) => ({
    url: `https://a.test${path}`,
    ...(layout ? { layout } : {}),
  });
  const post = ['main', 'article.post', 'h1.title', 'div.author', 'div.body'];
  const names = (pages: Array<{ url: string; layout?: string[] }>, oneOf: string[] = []) => {
    const t = groupPages(pages, 8, oneOf);
    return pages.map((p) => t.get(p.url));
  };

  it('three posts that are built the same are one kind; the blog home and its author page are not', () => {
    expect(
      names([
        at('/blog', ['main', 'div.grid', 'div.card']),
        at('/blog/hello', post),
        at('/blog/second', [...post, 'div.gallery']),
        at('/blog/a-much-longer-title-than-the-others', post),
        at('/blog/authors', ['main', 'ul.people', 'div.person']),
      ]),
    ).toEqual(['/blog', '/blog/:item', '/blog/:item', '/blog/:item', '/blog/authors']);
  });

  it('two alike pages stay two pages', () => {
    expect(names([at('/company/about', post), at('/company/team', post)])).toEqual([
      '/company/about',
      '/company/team',
    ]);
  });

  it('many screens under one address that look different all stay', () => {
    const app = Array.from({ length: 9 }, (_, i) =>
      at(`/app/s${i}`, [
        'main',
        `div.a${'x'.repeat(i + 1)}`,
        `div.b${'y'.repeat(i + 1)}`,
        `p.c${'z'.repeat(i + 1)}`,
      ]),
    );
    expect(new Set(names(app)).size).toBe(9);
  });

  it('screens in the menu stay apart even when they share a frame; posts do not', () => {
    const screens = ['inbox', 'reports', 'team', 'files'].map((x) => ({
      ...at(`/app/${x}`, post),
      menu: true,
    }));
    expect(new Set(names(screens)).size).toBe(4);
    const one = [
      { ...at('/blog/a', post), menu: true },
      ...['b', 'c', 'd'].map((x) => at(`/blog/${x}`, post)),
    ];
    expect(names(one)).toEqual(['/blog/a', '/blog/:item', '/blog/:item', '/blog/:item']);
  });

  it('pages too plain to compare all stay when they are few', () => {
    const plain = ['pricing', 'help', 'settings', 'team'].map((x) => at(`/spa/${x}`, ['main', 'h1']));
    expect(new Set(names(plain)).size).toBe(4);
  });

  it('the menu is what other parts link to, or a side menu; previous and next links are not', () => {
    const u = (p: string) => `https://a.test${p}`;
    const l = (from: string, to: string) => ({ from: u(from), to: u(to) });
    const app = ['/app/a', '/app/b', '/app/c'];
    const menu = menuPages([
      l('/', '/services/x'),
      ...app.flatMap((f) => app.map((t) => l(f, t))),
      l('/blog/one', '/blog/two'),
      l('/blog/three', '/blog/two'),
    ]);
    expect([...menu].map((x) => new URL(x).pathname).sort()).toEqual([...app, '/services/x']);
  });

  it('two kinds under one address keep one example each', () => {
    const doc = ['main', 'div.toc', 'div.doc', 'div.pager'];
    const t = names([
      ...['a', 'b', 'c', 'd'].map((x) => at(`/learn/${x}`, post)),
      ...['e', 'f', 'g'].map((x) => at(`/learn/${x}`, doc)),
    ]);
    expect(t).toEqual([...Array(4).fill('/learn/:item'), ...Array(3).fill('/learn/:item?layout-2')]);
  });

  it('a site under /en is not one collection', () => {
    const urls = Array.from({ length: 9 }, (_, i) => at(`/en/page${i}`, post));
    expect(new Set(names(urls)).size).toBe(9);
    expect(new Set(names(Array.from({ length: 9 }, (_, i) => at(`/tv/show${i}`, post)))).size).toBe(1);
  });

  it('pages that were never opened follow the address alone', () => {
    const urls = Array.from({ length: 9 }, (_, i) => at(`/blog/p${i}`));
    expect(new Set(names(urls))).toEqual(new Set(['/blog/:item']));
  });

  it("the user's own pattern makes one kind of top-level pages, and never takes the home of a part", () => {
    expect(names([at('/city-rome'), at('/city-paris'), at('/about')], ['/city-*'])).toEqual([
      '/city-*',
      '/city-*',
      '/about',
    ]);
    expect(oneOfPattern('https://a.test/blog', ['/blog/**'])).toBeUndefined();
    expect(oneOfPattern('https://a.test/blog/x/y', ['/blog/**'])).toBe('/blog/**');
  });

  it('alike compares what is shared', () => {
    expect(alike(['a', 'b'], ['a', 'b'])).toBe(1);
    expect(alike(['a', 'b'], ['b', 'c'])).toBeCloseTo(1 / 3);
    expect(alike([], ['a'])).toBe(0);
  });
});
