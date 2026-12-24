import { gunzipSync } from 'node:zlib';
import type { RobotsRules } from './robots.js';

export type Fetcher = (url: string) => Promise<{ status: number; body: Buffer }>;

const decode = (s: string) =>
  s
    .replace(/^<!\[CDATA\[|\]\]>$/g, '')
    .trim()
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

export function parseSitemap(xml: string): { urls: string[]; sitemaps: string[] } {
  const locs = (block: string) =>
    [...block.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map((m) => decode(m[1]!));
  if (/<sitemapindex[\s>]/i.test(xml)) return { urls: [], sitemaps: locs(xml) };
  return { urls: locs(xml), sitemaps: [] };
}

export async function collectSitemapUrls(
  origin: string,
  robots: RobotsRules | null,
  get: Fetcher,
  o: { maxUrls?: number; maxFiles?: number } = {},
): Promise<string[]> {
  const maxUrls = o.maxUrls ?? 5000;
  const maxFiles = o.maxFiles ?? 20;
  const queue = robots?.sitemaps.length
    ? [...robots.sitemaps]
    : [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`];
  const seen = new Set<string>();
  const urls: string[] = [];
  while (queue.length && seen.size < maxFiles && urls.length < maxUrls) {
    const u = queue.shift()!;
    if (seen.has(u)) continue;
    seen.add(u);
    let res: { status: number; body: Buffer };
    try {
      res = await get(u);
    } catch {
      continue;
    }
    if (res.status !== 200) continue;
    const isGz = res.body[0] === 0x1f && res.body[1] === 0x8b;
    let text: string;
    try {
      text = (isGz ? gunzipSync(res.body) : res.body).toString('utf8');
    } catch {
      continue;
    }
    const parsed = parseSitemap(text);
    queue.push(...parsed.sitemaps);
    for (const url of parsed.urls) {
      if (urls.length >= maxUrls) break;
      urls.push(url);
    }
  }
  return urls;
}
