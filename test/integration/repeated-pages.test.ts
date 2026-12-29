import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import { discover, discoverOptionsFrom } from '../../src/discover/crawler.js';
import { scopeFromConfig } from '../../src/url/scope.js';

// A small site: a blog with four posts of very different length, an app with nine different screens, three city pages, and four
// service pages that are built the same but are listed in the menu.
const SERVICES = ['design', 'build', 'care', 'train'];
const chrome = (body: string) =>
  `<!doctype html><title>x</title><header class="top"><nav class="links"><a href="/">Home</a><a href="/blog">Blog</a>${SERVICES.map((s) => `<a href="/services/${s}">${s}</a>`).join('')}</nav></header>${body}<footer class="end">©</footer>`;
const post = (n: number) =>
  chrome(
    `<main class="page"><article class="post post-${n}"><h1 class="title">Post ${n}</h1><div class="meta">By A</div><div class="prose">${'<p>Text</p>'.repeat(n * 3)}${n % 2 ? '<h2>More</h2><ul><li>One</li></ul><blockquote>Q</blockquote>' : '<img alt=""><table><tr><td>1</td></tr></table>'}</div></article></main>`,
  );
const POSTS = ['hello', 'news', 'a-post-with-a-very-long-title', 'last'];
const APP = ['inbox', 'reports', 'team', 'files', 'calendar', 'chat', 'goals', 'notes', 'usage'];
const CITIES = ['rome', 'paris', 'oslo'];
const pages: Record<string, string> = {
  '/': chrome(
    `<main class="home">${[...APP.map((a) => `/app/${a}`), ...CITIES.map((c) => `/city-${c}`)].map((h) => `<a href="${h}">${h}</a>`).join('')}</main>`,
  ),
  '/blog': chrome(
    `<main class="page"><div class="grid">${POSTS.map((p) => `<a class="card" href="/blog/${p}">${p}</a>`).join('')}</div></main>`,
  ),
  ...Object.fromEntries(POSTS.map((p, i) => [`/blog/${p}`, post(i + 1)])),
  ...Object.fromEntries(
    APP.map((a) => [
      `/app/${a}`,
      chrome(
        `<main class="page"><section class="${a}"><div class="${a}-list"><b class="${a}-row">${a}</b></div></section></main>`,
      ),
    ]),
  ),
  ...Object.fromEntries(
    SERVICES.map((s) => [
      `/services/${s}`,
      chrome(
        `<main class="page"><section class="intro"><div class="lead">${s}</div><div class="cards"></div></section></main>`,
      ),
    ]),
  ),
  ...Object.fromEntries(CITIES.map((c) => [`/city-${c}`, chrome(`<main class="city"><h1>${c}</h1></main>`)])),
};

let server: Server;
let base = '';
let pool: BrowserPool;
beforeAll(async () => {
  server = createServer((q, s) => {
    const html = pages[new URL(q.url!, 'http://x').pathname];
    s.writeHead(html ? 200 : 404, { 'content-type': 'text/html' }).end(html ?? 'no');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await pool?.close();
  server.close();
});

const found = async (more: Partial<Parameters<typeof buildRunConfig>[0]> = {}) => {
  const config = buildRunConfig({
    url: `${base}/`,
    figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
    authorized: true,
    ...more,
  });
  await pool?.close();
  pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 15_000,
    actionTimeoutMs: 5000,
    guard: {
      scope: scopeFromConfig(config),
      mutationGuard: 'strict',
      allowPost: [],
      figmaEndpointPrefix: 'http://127.0.0.1:1/',
      blockTrackers: true,
    },
  });
  const r = await discover(pool, discoverOptionsFrom(config));
  return r.routes.filter((x) => !x.skipReason).map((x) => new URL(x.canonical).pathname);
};
const under = (list: string[], start: string) => list.filter((p) => p.startsWith(start));

describe('pages that repeat with other content', () => {
  it('keeps the blog home and one post, and every screen of the app', async () => {
    const kept = await found();
    expect(kept).toContain('/blog');
    expect(under(kept, '/blog/')).toHaveLength(1);
    expect(under(kept, '/app/')).toHaveLength(9);
    expect(under(kept, '/city-')).toHaveLength(3);
    expect(under(kept, '/services/')).toHaveLength(4);
  }, 60_000);

  it('follows what the user asked for: two posts, one city, no app', async () => {
    const kept = await found({ samples: '2', oneOf: ['/city-*'], exclude: ['/app/**'] });
    expect(under(kept, '/blog/')).toHaveLength(2);
    expect(under(kept, '/city-')).toHaveLength(2);
    expect(under(kept, '/app/')).toHaveLength(0);
  }, 60_000);

  it('keeps every page when asked', async () => {
    expect(under(await found({ samples: 'all' }), '/blog/')).toHaveLength(4);
  }, 60_000);
});
