import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { PRESETS } from '../../src/config/viewports.js';
import { collectControls } from '../../src/interactions/candidates.js';
import { exploreStates } from '../../src/interactions/explorer.js';
import { buildRunConfig } from '../../src/config/load.js';
import type { RouteRow } from '../../src/store/db.js';
import { classifyControl } from '../../src/interactions/safety.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let pool: BrowserPool;
beforeAll(async () => {
  fx = await startFixtureServer();
  pool = new BrowserPool({
    headed: false,
    navTimeoutMs: 15_000,
    actionTimeoutMs: 5000,
    guard: {
      scope: { origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false },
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

describe('collectControls', () => {
  it('finds toggles, tabs, accordions, menus, dialogs and forms, and nothing destructive survives classification', async () => {
    const page = await pool.newPage(PRESETS.desktop!, 'capture');
    await page.goto(`${fx.base}/components`);
    const raw = await page.evaluate(collectControls, 50);
    const kinds = raw.map((r) => `${r.kind}:${r.name}`);
    expect(kinds).toEqual(
      expect.arrayContaining([
        'disclosure:Menu',
        'tab:Yearly',
        'details:Shipping',
        'menu:Account',
        'dialog:Open preview',
        'validation:Contact',
      ]),
    );
    const safe = raw.filter((r) => classifyControl(r).safe).map((r) => r.name);
    expect(safe).not.toContain('Delete account');
    expect(safe).not.toContain('Send');
    await page.close();
  });

  it('knows a header menu from the page content, and the same menu again on another page', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop',
    });
    const scope = { origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false };
    const explore = async (path: string) => {
      const route = { fetchUrl: fx.base + path } as unknown as RouteRow;
      const states = await exploreStates(pool, route, PRESETS.desktop!, config, scope);
      return Object.fromEntries(states.map((s) => [s.name, s.shared]));
    };
    const one = await explore('/shared-menu/one');
    const two = await explore('/shared-menu/two');
    expect(Object.keys(one).sort()).toEqual(['Menu: Products', 'Open: Details']);
    expect(one['Menu: Products']).toMatchObject({ region: 'header' });
    expect(one['Open: Details']).toBeUndefined();
    expect(two['Menu: Products']).toEqual(one['Menu: Products']);
  });
});
