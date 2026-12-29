import { describe, expect, it } from 'vitest';
import { applyPreset, buildRunConfig } from '../../src/config/load.js';
import { ESTIMATE_DEFAULTS, estimateRun, hasSignIn, parseSiteUrl } from '../../src/discover/preflight.js';
import type { Scope } from '../../src/url/scope.js';

const scope: Scope = {
  origins: ['https://shop.test'],
  pathPrefixes: [],
  include: [],
  exclude: [],
  hashRouting: 'auto',
};
const base = 'https://shop.test/';
const opts = { ...ESTIMATE_DEFAULTS, basis: 'sitemap' as const };

describe('estimateRun', () => {
  it('counts the start page, and keeps only what the crawler would keep', () => {
    const e = estimateRun(
      [
        'https://shop.test/about',
        'https://shop.test/logout', // destructive
        'https://shop.test/files/a.pdf', // binary
        'https://other.test/x', // off scope
        'https://shop.test/private/x', // robots
      ],
      base,
      scope,
      { ...opts, robotsAllow: (p) => !p.startsWith('/private') },
    );
    expect(e.pages).toBe(2);
    expect(e.screens).toBe(6);
  });

  it('samples a collection: many posts count as samplesPerTemplate', () => {
    const posts = Array.from({ length: 40 }, (_, i) => `https://shop.test/blog/post-${i}`);
    const e = estimateRun(['https://shop.test/blog', ...posts], base, scope, opts);
    // start page, /blog, and one post
    expect(e.pages).toBe(3);
    expect(e.repeated).toEqual([{ group: '/blog/:item', pages: 40 }]);
  });

  it('says how long one, two and three sizes take', () => {
    const e = estimateRun(['https://shop.test/a', 'https://shop.test/b'], base, scope, opts);
    expect(e.minutesBySizes).toEqual([8, 10, 12]);
    expect(e.minutesBySizes[2]).toBe(e.minutes);
  });

  it('never goes over the page limit', () => {
    const many = Array.from({ length: 400 }, (_, i) => `https://shop.test/p${i}/page`);
    expect(estimateRun(many, base, scope, { ...opts, maxPages: 20 }).pages).toBe(20);
  });

  it('counts the scan and the capture apart, plus organizing, and says it is the least', () => {
    const e = estimateRun([], base, scope, opts);
    expect(e.pages).toBe(1);
    expect([e.scanMinutes, e.captureMinutes, e.minutes]).toEqual([1, 2, 6]);
    expect(e.note).toMatch(/at least/);
  });

  it('a start page with only its own links says it is probably much more', () => {
    expect(estimateRun([], base, scope, { ...opts, basis: 'home-page links' }).note).toMatch(/much more/);
  });

  it('uses the same limits as the crawler and the handoff preset', () => {
    const config = buildRunConfig(
      {
        url: 'https://shop.test/',
        figma: 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
        authorized: true,
      },
      applyPreset({}, 'handoff'),
    );
    expect(config.discovery.samplesPerTemplate).toBe(ESTIMATE_DEFAULTS.samplesPerTemplate);
    expect(config.discovery.templateFanout).toBe(ESTIMATE_DEFAULTS.templateFanout);
    expect(config.discovery.maxPages).toBe(ESTIMATE_DEFAULTS.maxPages);
    expect(config.viewports).toHaveLength(ESTIMATE_DEFAULTS.viewports);
  });
});

describe('hasSignIn', () => {
  it('a visible password field or a Sign in button', () => {
    expect(hasSignIn({ password: true, authButtons: 0, links: [] })).toBe(true);
    expect(hasSignIn({ password: false, authButtons: 1, links: [] })).toBe(true);
  });
  it('a login-like link', () => {
    expect(hasSignIn({ password: false, authButtons: 0, links: ['https://x.test/auth/sign-in'] })).toBe(true);
    expect(hasSignIn({ password: false, authButtons: 0, links: ['https://x.test/login?next=/a'] })).toBe(
      true,
    );
    expect(hasSignIn({ password: false, authButtons: 0, links: ['https://x.test/account/orders'] })).toBe(
      true,
    );
  });
  it('nothing sign-in-like', () => {
    expect(
      hasSignIn({
        password: false,
        authButtons: 0,
        links: ['https://x.test/pricing', 'https://x.test/blog/login-tips-2'],
      }),
    ).toBe(false);
  });
});

describe('parseSiteUrl', () => {
  it('accepts http and https only', () => {
    expect(parseSiteUrl('https://a.test/x')?.host).toBe('a.test');
    expect(parseSiteUrl('http://127.0.0.1:4600/')?.host).toBe('127.0.0.1:4600');
    expect(parseSiteUrl('ftp://a.test')).toBeNull();
    expect(parseSiteUrl('a.test')).toBeNull();
    expect(parseSiteUrl('javascript:alert(1)')).toBeNull();
  });
});

it('estimates the Figma calls of the run', () => {
  const e = estimateRun([], base, scope, { ...opts, viewports: 3 });
  expect(e.figmaCalls).toBe(Math.ceil(e.screens * 2.2) + 30);
});
