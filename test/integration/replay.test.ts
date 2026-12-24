import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { PRESETS } from '../../src/config/viewports.js';
import { AppError } from '../../src/errors.js';
import { installMocks, replaySteps } from '../../src/interactions/replay.js';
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
      mutationGuard: 'strict',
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

describe('replaySteps and mocks', () => {
  it('clicks tabs, blocks destructive clicks when untrusted, validates without POST, refuses password fill, and mocks GETs', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await page.goto(`${fx.base}/components`);

    await replaySteps(page, [{ click: { role: 'tab', name: 'Yearly', exact: true } }], {
      scope: scope(),
      trusted: false,
    });
    expect(await page.getByRole('tab', { name: 'Yearly' }).getAttribute('aria-selected')).toBe('true');

    await expect(
      replaySteps(page, [{ click: { role: 'button', name: 'Delete account', exact: true } }], {
        scope: scope(),
        trusted: false,
      }),
    ).rejects.toMatchObject({ code: 'LMC-INT-002' } satisfies Partial<AppError>);

    const postsBefore = fx.requests.filter((r) => r.method === 'POST').length;
    await replaySteps(page, [{ validate: {} }], { scope: scope(), trusted: false });
    expect(fx.requests.filter((r) => r.method === 'POST').length).toBe(postsBefore);
    expect(await page.locator('form.invalid, :invalid').count()).toBeGreaterThan(0);

    await expect(
      replaySteps(page, [{ fill: { target: { css: 'input[type=password]' }, value: 'x' } }], {
        scope: scope(),
        trusted: true,
      }),
    ).rejects.toMatchObject({ code: 'LMC-INT-002' } satisfies Partial<AppError>);

    await installMocks(page, [{ url: '**/api/items*', status: 200, json: [] }]);
    await page.goto(`${fx.base}/components?items=1`);
    await page.waitForFunction(() => document.getElementById('items')?.textContent === 'No items');
    expect(await page.locator('#items').textContent()).toBe('No items');
    await page.close();
  });
});
