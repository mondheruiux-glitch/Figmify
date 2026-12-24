import { describe, expect, it } from 'vitest';
import { normalizeUrl, routePath } from '../../src/url/normalize.js';
import { classifyUrl, inScope, type Scope } from '../../src/url/scope.js';

const scope: Scope = {
  origins: ['https://shop.test'],
  pathPrefixes: [],
  include: [],
  exclude: ['/admin/**'],
  hashRouting: false,
};
const base = 'https://shop.test/start';

describe('normalizeUrl', () => {
  it.each([
    ['https://Shop.TEST:443/a/?utm_source=x&b=2&a=1#top', 'https://shop.test/a?a=1&b=2'],
    ['/index.html', 'https://shop.test/'],
    ['//shop.test//x//y/', 'https://shop.test/x/y'],
    ['?gclid=1&fbclid=2', 'https://shop.test/start'],
  ])('%s → %s', (raw, canonical) => {
    expect(normalizeUrl(raw, base, { hashRouting: false })?.canonical).toBe(canonical);
  });

  it('keeps hash routes only when asked', () => {
    expect(normalizeUrl('/#/settings', base, { hashRouting: true })?.canonical).toBe(
      'https://shop.test/#/settings',
    );
    expect(normalizeUrl('/#/settings', base, { hashRouting: false })?.canonical).toBe('https://shop.test/');
  });

  it('auto keeps word hash views and drops text fragments', () => {
    const auto = { hashRouting: 'auto' as const };
    expect(normalizeUrl('/#live-tv', base, auto)?.canonical).toBe('https://shop.test/#live-tv');
    expect(normalizeUrl('/#explore/film-drama', base, auto)?.canonical).toBe(
      'https://shop.test/#explore/film-drama',
    );
    expect(normalizeUrl('/#!/a', base, auto)?.canonical).toBe('https://shop.test/#!/a');
    for (const raw of ['/#', '/#:~:text=hi', '/#1', '/#a b']) {
      expect(normalizeUrl(raw, base, auto)?.canonical).toBe('https://shop.test/');
    }
    expect(normalizeUrl('/#live-tv', base, { hashRouting: false })?.canonical).toBe('https://shop.test/');
  });

  it('routePath turns a hash view into a path for names and grouping', () => {
    expect(routePath('https://s.test/#explore/films')).toBe('/explore/films');
    expect(routePath('https://s.test/app#/a/b')).toBe('/app/a/b');
    expect(routePath('https://s.test/a#:~:text=x')).toBe('/a');
    expect(routePath('https://s.test/')).toBe('/');
  });

  it('keeps the original path for fetching', () => {
    expect(normalizeUrl('/a/', base, { hashRouting: false })?.fetchUrl).toBe('https://shop.test/a/');
  });

  it('drops non-http schemes', () => {
    for (const raw of ['mailto:a@b.c', 'tel:123', 'javascript:void(0)', 'data:text/html,x']) {
      expect(normalizeUrl(raw, base, { hashRouting: false })).toBeNull();
    }
  });
});

describe('classifyUrl', () => {
  it.each([
    ['https://other.test/', 'off-scope'],
    ['/logout', 'destructive'],
    ['/account/delete?id=3', 'destructive'],
    ['/cart/add-to-cart?sku=1', 'destructive'],
    ['/auth/sign-out', 'destructive'],
    ['/files/report.pdf', 'binary'],
    ['/admin/users', 'excluded'],
  ])('%s is rejected as %s', (raw, reason) => {
    expect(classifyUrl(raw, base, scope)).toEqual({ ok: false, reason });
  });

  it('accepts normal pages and returns canonical + fetch URLs', () => {
    expect(classifyUrl('/pricing/?utm_medium=x', base, scope)).toEqual({
      ok: true,
      canonical: 'https://shop.test/pricing',
      fetchUrl: 'https://shop.test/pricing/',
    });
  });

  it('does not treat words that merely contain a keyword as destructive', () => {
    expect(classifyUrl('/payments-guide', base, scope).ok).toBe(false); // "payments" contains "payment": refused on purpose
    expect(classifyUrl('/removal-services', base, scope).ok).toBe(true);
    expect(classifyUrl('/blog/delete-old-habits', base, scope).ok).toBe(false); // conservative: delete as a whole segment word
  });

  it('honors include lists and robots', () => {
    const s = { ...scope, include: ['/docs/**'] };
    expect(classifyUrl('/pricing', base, s)).toEqual({ ok: false, reason: 'not-included' });
    expect(classifyUrl('/docs/a', base, s, () => false)).toEqual({ ok: false, reason: 'robots' });
  });

  it('checks path prefixes in inScope', () => {
    expect(inScope('https://shop.test/app/x', { ...scope, pathPrefixes: ['/app'] })).toBe(true);
    expect(inScope('https://shop.test/apples', { ...scope, pathPrefixes: ['/app'] })).toBe(false);
  });
});
