import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { CaptureInjector } from '../../src/figma/injector.js';
import { endpointPrefix } from '../../src/figma/contract.js';
import { PRESETS } from '../../src/config/viewports.js';
import { startFakeFigma, type FakeFigma } from '../fixtures/fake-figma.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let ff: FakeFigma;
let pool: BrowserPool;
let injector: CaptureInjector;

beforeAll(async () => {
  fx = await startFixtureServer();
  ff = await startFakeFigma();
  pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 15_000,
    actionTimeoutMs: 5000,
    guard: {
      scope: { origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false },
      mutationGuard: 'graphql-read',
      allowPost: [],
      figmaEndpointPrefix: endpointPrefix(ff.contract),
      blockTrackers: true,
    },
  });
  injector = new CaptureInjector(ff.contract);
});
afterAll(async () => {
  await pool.close();
  await ff.close();
  await fx.close();
});

describe('CaptureInjector', () => {
  it('uploads one capture and refuses to reuse the ID', async () => {
    const id = ff.issue();
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await page.goto(`${fx.base}/about`);
    const r = await injector.capture(page, id, { timeoutMs: 10_000 });
    expect(r.status).toBe(200);
    expect(ff.submissions.at(-1)).toMatchObject({ captureId: id, width: 1440 });
    await expect(injector.capture(page, id, { timeoutMs: 10_000 })).rejects.toThrow(/LMC-CAP-004/);
    await page.close();
  });

  it('works on a page with a strict Content-Security-Policy', async () => {
    const page = await pool.newPage(PRESETS.mobile!, 'capture');
    await page.goto(`${fx.base}/csp`);
    const r = await injector.capture(page, ff.issue(), { timeoutMs: 10_000 });
    expect(r.status).toBe(200);
    expect(ff.submissions.at(-1)!.width).toBe(390);
    await page.close();
  });

  it('fails fast with LMC-CAP-001 when the entry point is missing', async () => {
    const bad = new CaptureInjector({ ...ff.contract, apiCall: 'figma.doesNotExist' });
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await page.goto(`${fx.base}/about`);
    await expect(bad.capture(page, ff.issue(), { timeoutMs: 10_000 })).rejects.toThrow(/LMC-CAP-001/);
    await page.close();
  });

  it('reports the upload size and fails fast when it is over budget', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await page.goto(`${fx.base}/about`);
    const ok = await injector.capture(page, ff.issue(), { timeoutMs: 10_000 });
    expect(ok.bodyBytes).toBeGreaterThan(100);
    ff.delayMs = 5000;
    const t0 = Date.now();
    await expect(
      injector.capture(page, ff.issue(), { timeoutMs: 10_000, maxUploadBytes: 100, uploadFloorBps: 150_000 }),
    ).rejects.toMatchObject({ code: 'LMC-CAP-006', retryable: true });
    expect(Date.now() - t0).toBeLessThan(3000);
    ff.delayMs = 0;
    await page.close();
  });

  it('waits longer than the base timeout while a sized upload is answered', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await page.goto(`${fx.base}/about`);
    ff.delayMs = 2500;
    // The base timeout (1 s) would fire before the answer; the size-aware wait (≥ 30 s) does not.
    const r = await injector.capture(page, ff.issue(), { timeoutMs: 1000 });
    expect(r.status).toBe(200);
    ff.delayMs = 0;
    await page.close();
  });
});
