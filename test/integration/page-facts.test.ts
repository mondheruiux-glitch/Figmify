import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { collectPageFacts } from '../../src/discover/page-facts.js';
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

describe('collectPageFacts', () => {
  it('records anchor regions, CTAs and role signals', async () => {
    const page = await browser.newPage();
    await page.goto(`${fx.base}/nav`);
    const f = await page.evaluate(collectPageFacts, 6);
    const by = (path: string, region: string) =>
      f.anchors.find((a) => new URL(a.href).pathname === path && a.region === region);
    expect(by('/pricing', 'nav')).toBeTruthy();
    expect(by('/pricing', 'main')?.cta).toBe(true);
    expect(by('/about', 'footer')).toBeTruthy();
    expect(by('/', 'header')).toBeTruthy();
    expect(f.signals).toMatchObject({
      password: true,
      email: true,
      search: true,
      product: true,
      forms: 1,
      h1: 'Lamp',
    });
    expect(f.signals.prices).toBe(2);
    expect(f.signals.jsonLd).toContain('Product');
    await page.close();
  });

  it('drops the fragment of in-page anchors and keeps hash views', async () => {
    const page = await browser.newPage();
    await page.goto(`${fx.base}/hash-app`);
    const f = await page.evaluate(collectPageFacts, 6);
    const hrefs = f.anchors.map((a) => new URL(a.href).hash);
    expect(hrefs).toEqual(expect.arrayContaining(['#live', '#explore/films', '#same']));
    expect(hrefs).not.toContain('#top');
    expect(hrefs).not.toContain('#home');
    // The closed sign-in dialog is in every view; it does not make the page a sign-in page.
    expect(f.signals.password).toBe(false);
    await page.close();
  });
});
