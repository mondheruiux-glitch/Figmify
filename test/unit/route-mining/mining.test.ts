import { describe, expect, it } from 'vitest';
import {
  looksLikePath,
  mineRoutes,
  patternMatches,
  routerTablePaths,
} from '../../../src/discover/route-mining.js';
import { SAMPLES } from './samples.js';

const run = (s: { html: string; scripts: ReadonlyArray<{ url: string; body: string }> }, baseDir = '/') =>
  mineRoutes({ html: s.html, scripts: [...s.scripts], baseDir });
const paths = (s: Parameters<typeof run>[0], baseDir?: string) =>
  run(s, baseDir).candidates.map((c) => c.path);

describe('route mining, one framework at a time', () => {
  it('Next.js pages router: the build manifest, without internals, APIs and dynamic pages named as such', () => {
    const r = run(SAMPLES.nextPages);
    expect(r.candidates.map((c) => c.path)).toEqual(['/', '/pricing']);
    expect(r.candidates[0]!.framework).toBe('next-pages');
  });
  it('Next.js app router: segments of page chunks; groups vanish; [id] is dynamic', () => {
    const r = run(SAMPLES.nextApp);
    expect(r.candidates.map((c) => c.path).sort()).toEqual(['/', '/cart', '/dashboard', '/users/:id']);
    expect(r.candidates.find((c) => c.path === '/users/:id')!.dynamic).toBe(true);
  });
  it('Nuxt: pages chunks; index is the folder, _id a parameter', () => {
    expect(paths(SAMPLES.nuxt).sort()).toEqual(['/', '/about', '/users/:id']);
  });
  it('SvelteKit: the dictionary of the start script, groups removed', () => {
    expect(paths(SAMPLES.sveltekit).sort()).toEqual(['/', '/about', '/blog/:slug', '/inbox']);
  });
  it('Remix / React Router 7: the manifest, children joined to parents', () => {
    expect(paths(SAMPLES.remix).sort()).toEqual(['/', '/docs', '/docs/intro']);
  });
  it('Gatsby: component chunk names', () => {
    expect(paths(SAMPLES.gatsby).sort()).toEqual(['/', '/about', '/contact-us']);
  });
  it('router tables: nested children join their parent, relative paths join the base, wildcards are dropped', () => {
    expect(paths(SAMPLES.routerTable, '/app/').sort()).toEqual([
      '/app/account',
      '/app/account/billing/history',
      '/app/account/settings',
      '/app/products/:id',
    ]);
    const r = run(SAMPLES.routerTable, '/app/');
    expect(r.candidates.find((c) => c.path === '/app/products/:id')!.dynamic).toBe(true);
  });
  it('navigation strings: calls and to/href keys; assets, APIs and internals are not paths', () => {
    expect(paths(SAMPLES.strings).sort()).toEqual(['/legacy', '/old-home', '/team', '/welcome']);
  });
  it('Next basePath is put in front of manifest paths', () => {
    const s = {
      html: '<script id="__NEXT_DATA__">{"basePath":"/docs"}</script>',
      scripts: SAMPLES.nextPages.scripts,
    };
    expect(paths(s)).toEqual(['/docs', '/docs/pricing']);
  });
});

describe('route mining, limits and helpers', () => {
  it('keeps at most 500 candidates and counts the rest', () => {
    const body = Array.from({ length: 700 }, (_, i) => `navigate("/p${i}")`).join(';');
    const r = mineRoutes({ html: '', scripts: [{ url: 'http://s.test/a.js', body }], baseDir: '/' });
    expect(r.candidates).toHaveLength(500);
    expect(r.dropped).toBe(200);
  });
  it('reads 512 KB of a file and 2 MB of a site, and says how much it ignored', () => {
    const big = 'a'.repeat(600_000);
    const r = mineRoutes({
      html: '',
      scripts: [1, 2, 3, 4, 5].map((i) => ({ url: `http://s.test/${i}.js`, body: big })),
      baseDir: '/',
    });
    // 5 files of 600 KB: 512 KB of each is allowed, but only 2 MB in all
    expect(r.truncatedBytes).toBe(5 * 600_000 - 2_000_000);
  });
  it('is fast on a 512 KB one-line input built to hurt backtracking and lexers', () => {
    const inputs = [
      'a'.repeat(512_000),
      '"'.repeat(512_000),
      "path:'".repeat(80_000),
      '{path:"/a",children:['.repeat(25_000),
      'navigate(     '.repeat(40_000),
      '["/x",'.repeat(80_000),
      '_nuxt/pages/'.repeat(40_000),
      'static/chunks/app/'.repeat(28_000),
      'component---src-pages-'.repeat(23_000),
      'dictionary' + '"/a":['.repeat(80_000),
      '{'.repeat(512_000),
      'to:'.repeat(170_000),
    ];
    for (const body of inputs) {
      const t = Date.now();
      mineRoutes({ html: '', scripts: [{ url: 'http://s.test/x.js', body }], baseDir: '/' });
      expect(Date.now() - t, `${body.slice(0, 20)}…`).toBeLessThan(200);
    }
  });
  it('looksLikePath', () => {
    for (const ok of ['/', '/a', '/a/b-c', '/docs/intro.html', '/a_b'])
      expect(looksLikePath(ok), ok).toBe(true);
    for (const bad of ['a', '//x', '/a b', '/x.js', '/api/x', '/_next/x', '/static/a', '/a(b)', ''])
      expect(looksLikePath(bad), bad).toBe(false);
  });
  it('patternMatches', () => {
    expect(patternMatches('/team/:id', '/team/42')).toBe(true);
    expect(patternMatches('/team/:id', '/team')).toBe(false);
    expect(patternMatches('/docs/*', '/docs/a/b')).toBe(true);
    expect(patternMatches('/docs/*', '/other/a')).toBe(false);
  });
  it('routerTablePaths: quoted keys (JSON) work too', () => {
    expect(routerTablePaths('[{"path":"/a","children":[{"path":"b"}]}]', '/')).toEqual(['/a', '/a/b']);
  });
});
