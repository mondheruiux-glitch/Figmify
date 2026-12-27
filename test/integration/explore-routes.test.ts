import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import { PRESETS } from '../../src/config/viewports.js';
import { exploreRoutes } from '../../src/interactions/explore-routes.js';
import type { RouteRow } from '../../src/store/db.js';
import { scopeFromConfig } from '../../src/url/scope.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let pool: BrowserPool;
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => {
  await pool?.close();
  await fx.close();
});

describe('exploreRoutes', () => {
  it('finds the same states in the same order with one worker or three', async () => {
    const config = buildRunConfig({
      url: `${fx.base}/`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
    });
    const scope = scopeFromConfig(config);
    pool = new BrowserPool({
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
    // The first page is the slowest to explore, and two pages offer the same sign-in.
    const routes = ['/wizard', '/shared-menu/one', '/wizard?again', '/shared-menu/two'].map(
      (path, i) =>
        ({ id: `r${i}`, runId: 'run', canonical: fx.base + path, fetchUrl: fx.base + path }) as RouteRow,
    );
    const names = async (workers: number) =>
      (await exploreRoutes(pool, routes, [PRESETS.desktop!], config, scope, { workers })).map((f) => ({
        states: f.states.map((s) => `${s.source} ${s.name}`),
        notes: f.notes,
        failed: f.failed,
      }));
    const alone = await names(1);
    expect(await names(3)).toEqual(alone);
    const signIn = alone.map((f) => f.states.filter((s) => s.startsWith('anonymous')).length);
    expect(signIn).toEqual([2, 0, 0, 0]);
    expect(alone[1]!.states).toEqual(['auto Menu: Products', 'auto Open: Details']);
  }, 240_000);
});
