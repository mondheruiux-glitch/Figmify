import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../../src/browser/pool.js';
import { buildRunConfig } from '../../src/config/load.js';
import { discover, discoverOptionsFrom } from '../../src/discover/crawler.js';
import { planJobs, unchangedRoutes } from '../../src/plan.js';
import { Store } from '../../src/store/db.js';
import { scopeFromConfig } from '../../src/url/scope.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
beforeAll(async () => (fx = await startFixtureServer()));
afterAll(async () => fx.close());

describe('incremental re-scans', () => {
  it('plans 0 jobs when structure and text match previous run, and plans only changed routes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lmcap-inc-'));
    const store = new Store(join(dir, 'lmcap.db'));
    const config = buildRunConfig({
      url: `${fx.base}/about`,
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop',
      maxDepth: '0',
    });
    const pool = new BrowserPool({
      headed: false,
      navTimeoutMs: 15_000,
      actionTimeoutMs: 5000,
      guard: {
        scope: scopeFromConfig(config),
        mutationGuard: 'strict',
        allowPost: [],
        figmaEndpointPrefix: 'http://127.0.0.1:1/',
        blockTrackers: true,
      },
    });
    try {
      const scanIntoRun = async (prevRunId?: string) => {
        const run = store.createRun({
          startUrl: config.startUrl,
          fileKey: config.figma.fileKey,
          fileUrl: config.figma.fileUrl,
          config,
        });
        const res = await discover(pool, discoverOptionsFrom(config, scopeFromConfig(config)));
        for (const r of res.routes) {
          const row = store.upsertRoute(run.id, {
            canonical: r.canonical,
            fetchUrl: r.fetchUrl,
            depth: r.depth,
            source: r.source,
            template: r.template,
            ord: r.ord,
          });
          store.updateRoute(row.id, {
            status: r.skipReason ? 'skipped' : 'keep',
            structureHash: r.structureHash ?? null,
            textHash: r.textHash ?? null,
          });
        }
        const unchanged = prevRunId
          ? unchangedRoutes(store, prevRunId, store.listRoutes(run.id, 'keep'))
          : new Map();
        const planned = planJobs(store, run.id, config, [], new Set(unchanged.keys()));
        return { run, planned };
      };

      const first = await scanIntoRun();
      expect(first.planned.jobs).toBe(1);
      store.setRunStatus(first.run.id, 'done');

      const second = await scanIntoRun(first.run.id);
      expect(second.planned.jobs).toBe(0);
      expect(second.planned.unchanged).toBe(1);

      // Simulate text edit on stored route in first run, then re-scan
      const prevRoute = store.listRoutes(first.run.id, 'keep')[0]!;
      store.updateRoute(prevRoute.id, { textHash: 'edited-hash' });
      const third = await scanIntoRun(first.run.id);
      expect(third.planned.jobs).toBe(1);
      expect(third.planned.unchanged).toBe(0);
    } finally {
      await pool.close();
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
