import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runLogin } from '../../src/capture/session.js';
import { BrowserPool } from '../../src/browser/pool.js';
import { navigate } from '../../src/capture/navigate.js';
import { PRESETS } from '../../src/config/viewports.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => fx.close());

describe('saved sessions', () => {
  it('saves a session after a manual login and uses it for capture', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lmcap-auth-'));
    const outFile = join(dir, 'auth.json');
    const res = await runLogin({
      url: `${fx.base}/login`,
      profileDir: join(dir, 'profile'),
      outFile,
      headless: true,
      waitForUser: async (page) => {
        await page.context().addCookies([{ name: 'session', value: 'ok', url: fx.base }]); // stands in for the human
      },
    });
    expect(res.cookies).toBe(1);
    expect(statSync(outFile).mode & 0o777).toBe(0o600);
    expect(readFileSync(outFile, 'utf8')).toContain('"session"');

    const scope = { origins: [fx.base], pathPrefixes: [], include: [], exclude: [], hashRouting: false };
    const pool = new BrowserPool({
      headed: false,
      navTimeoutMs: 15_000,
      actionTimeoutMs: 5000,
      storageStatePath: outFile,
      guard: {
        scope,
        mutationGuard: 'strict',
        allowPost: [],
        figmaEndpointPrefix: 'http://127.0.0.1:1/',
        blockTrackers: true,
      },
    });
    try {
      const page = await pool.newPage(PRESETS.desktop!, 'capture');
      const nav = await navigate(page, `${fx.base}/protected/home`, scope, {
        timeoutMs: 10_000,
        auth: { loginUrlPattern: '/login' },
      });
      expect(nav.status).toBe(200);
    } finally {
      await pool.close();
    }
  });
});
