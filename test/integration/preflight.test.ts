import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { preflight } from '../../src/cli/commands/preflight.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => fx.close());

const FIGMA = 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Site?node-id=1-2';

let out: string[] = [];
beforeEach(() => {
  out = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((c: string | Uint8Array) => {
    out.push(String(c));
    return true;
  });
});
afterEach(() => vi.restoreAllMocks());
const result = () => JSON.parse(out.join('').trim().split('\n').pop()!) as Record<string, any>;

describe('preflight', () => {
  it('reports the site, the file and a rough size, and changes nothing', async () => {
    const before = fx.requests.length;
    await preflight(['--url', `${fx.base}/`, '--figma', FIGMA]);
    const r = result();
    expect(r).toMatchObject({
      ok: true,
      fileKey: 'AbCdEfGhIjKlMnOpQrStUv',
      fileType: 'design',
      reachable: true,
      status: 200,
      robots: 'allows',
      needsLogin: false,
      savedLogin: false,
    });
    expect(r.title).toBe('Home | Shop');
    // the sitemap lists / and /hidden (and a robots-disallowed page); the page links /about, /pricing and /blog
    expect(r.estimate).toMatchObject({ basis: 'sitemap', pages: 5, screens: 15 });
    expect(r.estimate.minutes).toBeGreaterThan(0);
    // one GET each for robots.txt, the start page and the sitemap; nothing else was visited
    const paths = fx.requests.slice(before).map((q) => q.path.split('?')[0]);
    expect(fx.requests.slice(before).every((q) => q.method === 'GET')).toBe(true);
    expect(paths).not.toContain('/about');
    expect(paths).not.toContain('/logout');
  });

  it('a robots-disallowed start page is a warning, not a stop', async () => {
    await preflight(['--url', `${fx.base}/private/secret`, '--figma', FIGMA]);
    const r = result();
    expect(r.robots).toBe('disallows');
    expect(r.warnings.join(' ')).toMatch(/robots/);
  });

  it('a site that sends visitors to another origin stops with LMC-NAV-003', async () => {
    const other = await startFixtureServer();
    try {
      await expect(
        preflight([
          '--url',
          `${fx.base}/redirect-to?to=${encodeURIComponent(other.base + '/')}`,
          '--figma',
          FIGMA,
        ]),
      ).rejects.toMatchObject({ code: 'LMC-NAV-003' });
    } finally {
      await other.close();
    }
  });

  it('a page that answers 404 stops with LMC-NAV-002', async () => {
    await expect(preflight(['--url', `${fx.base}/no-such-page`, '--figma', FIGMA])).rejects.toMatchObject({
      code: 'LMC-NAV-002',
    });
  });

  it('a site that does not answer stops with LMC-NAV-001', async () => {
    await expect(preflight(['--url', 'http://127.0.0.1:1/', '--figma', FIGMA])).rejects.toMatchObject({
      code: 'LMC-NAV-001',
    });
  });

  it('a Figma link that is not a Design file stops before any visit', async () => {
    const before = fx.requests.length;
    await expect(
      preflight([
        '--url',
        `${fx.base}/`,
        '--figma',
        'https://www.figma.com/board/AbCdEfGhIjKlMnOpQrStUv/Jam',
      ]),
    ).rejects.toMatchObject({ code: 'LMC-FIG-001' });
    expect(fx.requests.length).toBe(before);
  });

  it('a site address that is not http(s) stops with LMC-CFG-001', async () => {
    await expect(preflight(['--url', 'shop.test', '--figma', FIGMA])).rejects.toMatchObject({
      code: 'LMC-CFG-001',
    });
  });
});
