import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { NetworkTracker } from '../../src/browser/network-tracker.js';
import { makeReady } from '../../src/capture/ready.js';
import { navigate } from '../../src/capture/navigate.js';
import { DEFAULT_HIDE_SELECTORS, ReadySchema } from '../../src/config/schema.js';
import { PRESETS } from '../../src/config/viewports.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let pool: BrowserPool;
const scope = () => ({ origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false });

beforeAll(async () => {
  fx = await startFixtureServer();
  pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 15_000,
    actionTimeoutMs: 5000,
    guard: {
      scope: scope(),
      mutationGuard: 'graphql-read',
      allowPost: [],
      figmaEndpointPrefix: 'http://127.0.0.1:1/',
      blockTrackers: true,
    },
  });
});
afterAll(async () => {
  await pool.close();
  await fx.close();
});

describe('makeReady', () => {
  it('reveals delayed animations, loads lazy images, hides banners and masks text', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    const tracker = new NetworkTracker(page);
    await navigate(page, `${fx.base}/`, scope(), { timeoutMs: 15_000 });
    const report = await makeReady(page, tracker, {
      ...ReadySchema.parse({}),
      hideSelectors: DEFAULT_HIDE_SELECTORS,
      maskSelectors: ['.email'],
      maxPageHeight: 16_000,
    });
    const state = await page.evaluate(() => ({
      reveal: getComputedStyle(document.querySelector('.reveal')!).opacity,
      lazyLoaded: (document.querySelector('img.lazy') as HTMLImageElement).naturalWidth > 0,
      banner: getComputedStyle(document.querySelector('#cookie-banner')!).display,
      email: document.querySelector('.email')!.textContent,
      scrollY: window.scrollY,
    }));
    expect(state).toEqual({
      reveal: '1',
      lazyLoaded: true,
      banner: 'none',
      email: 'xxxx.xxx@xxxxxxx.xxx',
      scrollY: 0,
    });
    expect(report.ms).toBeLessThan(8000);
    await page.close();
  });

  it('refuses a redirect that leaves the site', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await expect(navigate(page, `${fx.base}/redirect-away`, scope(), { timeoutMs: 15_000 })).rejects.toThrow(
      /LMC-NAV/,
    );
    await page.close();
  });

  it('detects a login wall', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await expect(
      navigate(page, `${fx.base}/protected/home`, scope(), {
        timeoutMs: 15_000,
        auth: { loginUrlPattern: '/login' },
      }),
    ).rejects.toThrow(/LMC-AUTH-001/);
    await page.close();
  });

  it('reports 404 as LMC-NAV-002', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await expect(navigate(page, `${fx.base}/nope`, scope(), { timeoutMs: 15_000 })).rejects.toThrow(
      /LMC-NAV-002/,
    );
    await page.close();
  });

  it('freeze: false leaves .reveal at its animated start', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    const tracker = new NetworkTracker(page);
    await navigate(page, `${fx.base}/`, scope(), { timeoutMs: 15_000 });
    await makeReady(page, tracker, {
      ...ReadySchema.parse({}),
      freeze: false,
      revealHidden: false,
      hideSelectors: DEFAULT_HIDE_SELECTORS,
      maskSelectors: [],
      maxPageHeight: 16_000,
    });
    const anim = await page.evaluate(() => {
      const el = document.querySelector('.reveal')!;
      const a = el.getAnimations()[0];
      return { op: getComputedStyle(el).opacity, state: a?.playState };
    });
    expect(anim.state).toBe('running');
    expect(Number(anim.op)).toBeLessThan(0.5);
    await page.close();
  });
});
