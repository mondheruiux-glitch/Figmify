import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import { PRESETS } from '../../src/config/viewports.js';
import { exploreAuth, exploreWizard } from '../../src/interactions/explorer.js';
import { replaySteps } from '../../src/interactions/replay.js';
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

const setup = () => {
  const config = buildRunConfig({
    url: `${fx.base}/`,
    figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
    authorized: true,
  });
  const scope = scopeFromConfig(config);
  pool ??= new BrowserPool({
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
  const url = `${fx.base}/wizard`;
  const route = { id: 'r1', runId: 'run1', canonical: url, fetchUrl: url } as RouteRow;
  return { config, scope, route, vp: PRESETS.desktop! };
};

describe('step walker', () => {
  it('walks both branches to the end, never presses Publish, leaves bank fields empty', async () => {
    const { config, scope, route, vp } = setup();
    const { screens, notes } = await exploreWizard(pool, route, vp, config, scope);
    const names = screens.map((s) => s.name);
    expect(names).toEqual(['Step 2: Give it a title', 'Step 3: Review', 'Step 3: Bank details']);
    expect(notes.join('\n')).toContain('Sort code');
    expect(notes.join('\n')).toContain('publish');
    // The label of the button pressed is kept, so a flow can say "Click Continue".
    const pressed = screens[0]!.steps.find((x) => 'advance' in x) as { as?: string } | undefined;
    expect(pressed?.as).toMatch(/\S/);
    expect(pressed!.as!.length).toBeLessThanOrEqual(60);

    // A saved screen can be rebuilt from its steps on a fresh page.
    const page = await pool.newPage(vp, 'capture');
    await page.goto(route.fetchUrl);
    await replaySteps(page, screens[1]!.steps, { scope, trusted: false });
    expect(await page.locator('h2:visible').innerText()).toBe('Review');
    expect(await page.title()).toBe('Wizard');
    await page.close();
  }, 90_000);

  it('captures the sign-in dialog and its forgot-password view', async () => {
    const { config, scope, route, vp } = setup();
    const screens = await exploreAuth(pool, route, vp, config, scope);
    expect(screens.map((s) => s.name)).toEqual(['Sign in', 'Sign in › Forgot password?']);
  }, 60_000);
});
