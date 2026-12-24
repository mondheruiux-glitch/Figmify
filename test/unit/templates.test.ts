import { describe, expect, it } from 'vitest';
import { assignTemplates, templateOf } from '../../src/url/templates.js';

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
