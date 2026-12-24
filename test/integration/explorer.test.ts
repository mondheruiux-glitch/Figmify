import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import { PRESETS } from '../../src/config/viewports.js';
import { exploreStates } from '../../src/interactions/explorer.js';
import type { RouteRow } from '../../src/store/db.js';
import { scopeFromConfig } from '../../src/url/scope.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => fx.close());

describe('exploreStates', () => {
  it('discovers safe visually distinct UI states without triggering destructive controls or POSTs', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
    });
    config.interactions.maxStatesPerRoute = 10;
    const scope = scopeFromConfig(config);
    const pool = new BrowserPool({
      headed: false,
      navTimeoutMs: 15_000,
      actionTimeoutMs: 5000,
      guard: {
        scope,
        mutationGuard: 'strict',
        allowPost: [],
        figmaEndpointPrefix: 'http://127.0.0.1:1/',
        blockTrackers: true,
      },
    });
    const route: RouteRow = {
      id: 'r1',
      runId: 'run1',
      canonical: `${fx.base}/components`,
      fetchUrl: `${fx.base}/components`,
      depth: 1,
      source: 'link',
      template: '/components',
      ord: 0,
      title: null,
      httpStatus: 200,
      structureHash: null,
      textHash: null,
      simhash: null,
      breakpoints: null,
      status: 'keep',
      skipReason: null,
      duplicateOf: null,
      via: null,
      hidden: false,
    };
    const postsBefore = fx.requests.filter((r) => r.method === 'POST').length;
    try {
      const states = await exploreStates(pool, route, PRESETS.desktop!, config, scope);
      const names = states.map((s) => s.name);
      expect(names).toEqual(
        expect.arrayContaining([
          'Open: Menu',
          'Tab: Yearly',
          'Expanded: Shipping',
          'Menu: Account',
          'Dialog: Open preview',
          'Validation: Contact',
        ]),
      );
      expect(names.some((n) => /Delete account|Send/i.test(n))).toBe(false);
      expect(fx.requests.filter((r) => r.method === 'POST').length).toBe(postsBefore);
    } finally {
      await pool.close();
    }
  });
});
