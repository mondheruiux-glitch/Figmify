import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { captureOnePage, createRuntime } from '../../src/runtime.js';
import { buildRunConfig } from '../../src/config/load.js';
import { startFakeFigma, type FakeFigma } from '../fixtures/fake-figma.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

const FIG = 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Site';
let fx: Fixture;
let ff: FakeFigma;

beforeAll(async () => {
  fx = await startFixtureServer();
  ff = await startFakeFigma();
});
afterAll(async () => {
  await ff.close();
  await fx.close();
});

describe('captureOnePage', () => {
  it('navigates, readies and uploads one screen with clean state', async () => {
    const config = buildRunConfig({ url: `${fx.base}/`, figma: FIG, authorized: true, viewports: 'desktop' });
    const rt = createRuntime(config, ff.contract);
    try {
      const r = await captureOnePage(rt, `${fx.base}/`, config.viewports[0]!, ff.issue());
      expect(r.ok).toBe(true);
      expect(r.timings.navMs + r.timings.readyMs + r.timings.captureMs).toBeLessThan(15_000);
      expect(ff.submissions.at(-1)).toMatchObject({ revealOpacity: '1', bannerVisible: false, width: 1440 });
      expect(fx.requests.some((q) => q.path === '/api/mutate' && q.method === 'POST')).toBe(false);
    } finally {
      await rt.close();
    }
  });
});
