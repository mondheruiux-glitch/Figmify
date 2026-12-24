import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { collectScreenFacts } from '../../src/capture/page-screen-facts.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let browser: Browser;
beforeAll(async () => {
  fx = await startFixtureServer();
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
  await fx.close();
});

describe('collectScreenFacts', () => {
  it('returns link rectangles in document coordinates and handoff facts, fast', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${fx.base}/nav`);
    const t0 = Date.now();
    const f = await page.evaluate(collectScreenFacts, { links: 80, elements: 4000 });
    expect(Date.now() - t0).toBeLessThan(300);
    expect(f.docW).toBe(1440);
    const cta = f.links.find((l) => new URL(l.href).pathname === '/pricing' && l.region === 'main')!;
    expect(cta.w).toBeGreaterThan(0);
    expect(cta.y).toBeGreaterThan(0);
    expect(f.headings).toEqual([{ level: 1, text: 'Lamp' }]);
    expect(f.landmarks).toEqual(expect.arrayContaining(['header', 'nav', 'main', 'footer']));
    expect(f.forms).toEqual([{ fields: 3, types: ['email', 'password', 'search'], required: 1 }]);
    expect(f.fonts[0]!.share).toBeGreaterThan(0);
    expect(f.colors.length).toBeGreaterThan(0);
    expect(f.colors[0]!.hex).toMatch(/^#[0-9a-f]{6}$/);
    await page.close();
  });

  it('reports the boxes of the controls it is asked about, and ignores keys that match nothing', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${fx.base}/nav`);
    const f = await page.evaluate(collectScreenFacts, {
      links: 80,
      elements: 4000,
      keys: ['a.btn-primary', '#nothing-here', 'a[href='], // the last is not a valid selector
    });
    expect(f.triggers).toHaveLength(1);
    expect(f.triggers![0]!.key).toBe('a.btn-primary');
    const link = f.links.find((l) => l.href.endsWith('/pricing') && l.region === 'main')!;
    expect(f.triggers![0]).toMatchObject({ x: link.x, y: link.y, w: link.w, h: link.h });
    const none = await page.evaluate(collectScreenFacts, { links: 80, elements: 4000 });
    expect(none.triggers).toBeUndefined();
    await page.close();
  });

  it('collects CSS custom properties from :root with resolved values', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${fx.base}/tokens`);
    const f = await page.evaluate(collectScreenFacts, { links: 80, elements: 4000 });
    expect(f.cssVars).toEqual(
      expect.arrayContaining([
        { name: '--color-brand', value: '#00c685' },
        { name: '--color-ink', value: '#111111' },
        { name: '--radius-card', value: '12px' },
        { name: '--space-4', value: '16px' },
      ]),
    );
    expect(f.cssVars.find((v) => v.name === '--not-a-token')).toBeUndefined();
    expect(f.cssVars.find((v) => v.name === '--alias')).toBeUndefined(); // var() alias: the source is already there
    await page.close();
  });
});
