import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseRobots, robotsAllows } from '../../src/url/robots.js';
import { collectSitemapUrls, parseSitemap } from '../../src/url/sitemap.js';

const ROBOTS = `
User-agent: Googlebot
Disallow: /

User-agent: *
Disallow: /private
Disallow: /*.json$
Allow: /private/press
Sitemap: /sitemap.xml
Sitemap: https://a.test/news-sitemap.xml
`;

describe('robots', () => {
  const rules = parseRobots(ROBOTS, 'https://a.test');
  it('uses the * group and resolves sitemap URLs', () => {
    expect(rules.disallow).toEqual(['/private', '/*.json$']);
    expect(rules.sitemaps).toEqual(['https://a.test/sitemap.xml', 'https://a.test/news-sitemap.xml']);
  });
  it.each([
    ['/', true],
    ['/private/x', false],
    ['/private/press/2024', true],
    ['/data.json', false],
    ['/data.json?x=1', true],
  ])('%s → %s', (path, ok) => expect(robotsAllows(rules, path)).toBe(ok));
});

describe('sitemap', () => {
  it('parses urlsets with entities and CDATA', () => {
    expect(
      parseSitemap(
        '<urlset><url><loc> https://a.test/?a=1&amp;b=2 </loc></url><url><loc><![CDATA[https://a.test/c]]></loc></url></urlset>',
      ),
    ).toEqual({
      urls: ['https://a.test/?a=1&b=2', 'https://a.test/c'],
      sitemaps: [],
    });
  });

  it('follows indexes, gunzips and stops at limits', async () => {
    const files: Record<string, Buffer> = {
      'https://a.test/sitemap.xml': Buffer.from(
        '<sitemapindex><sitemap><loc>https://a.test/s1.xml.gz</loc></sitemap><sitemap><loc>https://a.test/s2.xml</loc></sitemap></sitemapindex>',
      ),
      'https://a.test/s1.xml.gz': gzipSync('<urlset><url><loc>https://a.test/one</loc></url></urlset>'),
      'https://a.test/s2.xml': Buffer.from(
        '<urlset><url><loc>https://a.test/two</loc></url><url><loc>https://a.test/three</loc></url></urlset>',
      ),
    };
    const get = async (u: string) =>
      files[u] ? { status: 200, body: files[u]! } : { status: 404, body: Buffer.alloc(0) };
    const robots = { allow: [], disallow: [], sitemaps: [] };
    expect(await collectSitemapUrls('https://a.test', robots, get)).toEqual([
      'https://a.test/one',
      'https://a.test/two',
      'https://a.test/three',
    ]);
    expect(await collectSitemapUrls('https://a.test', robots, get, { maxUrls: 2 })).toHaveLength(2);
  });
});
