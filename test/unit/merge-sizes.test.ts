import { describe, expect, it } from 'vitest';
import { buildRunConfig } from '../../src/config/load.js';
import { mergeSizes, type FoundState } from '../../src/interactions/explore-routes.js';
import { planStateJobs } from '../../src/plan.js';
import { Store } from '../../src/store/db.js';

const found = (viewportId: string, name: string, content?: string): FoundState => ({
  viewportId,
  name,
  steps: [{ click: { role: 'button', name, exact: true } }],
  source: 'auto',
  ...(content ? { shared: { region: 'header' as const, content } } : {}),
});

describe('a state found at more than one size', () => {
  it('is one state that keeps every size, with what it opened at each', () => {
    const merged = mergeSizes([
      found('desktop', 'Menu', 'aaaaaaaaaaaaaaaa'),
      found('mobile', 'Menu', 'bbbbbbbbbbbbbbbb'),
      found('mobile', 'Filters'),
    ]);
    expect(merged.map((m) => [m.name, m.viewports])).toEqual([
      ['Menu', ['desktop', 'mobile']],
      ['Filters', ['mobile']],
    ]);
    expect(merged[0]!.shared?.desktop?.content).toBe('aaaaaaaaaaaaaaaa');
    expect(merged[0]!.shared?.mobile?.content).toBe('bbbbbbbbbbbbbbbb');
    expect(merged[1]!.shared).toBeNull();
  });

  it('plans a screen for each of them', () => {
    const config = buildRunConfig({
      url: 'https://example.com/',
      figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
      authorized: true,
      viewports: 'desktop,mobile',
    });
    const store = new Store(':memory:');
    const run = store.createRun({
      startUrl: config.startUrl,
      fileKey: config.figma.fileKey,
      fileUrl: config.figma.fileUrl,
      config,
    });
    const route = store.upsertRoute(run.id, {
      canonical: config.startUrl,
      fetchUrl: config.startUrl,
      depth: 0,
      source: 'start',
      template: '/',
      ord: 0,
    });
    store.updateRoute(route.id, { status: 'keep' });
    for (const st of mergeSizes([found('desktop', 'Menu'), found('mobile', 'Menu')]))
      store.upsertState(run.id, route.id, { ...st, ready: 'full', mocks: [] });
    expect(planStateJobs(store, run.id, config).jobs).toBe(2);
    expect(store.listJobs(run.id).map((j) => j.viewportId)).toEqual(['desktop', 'mobile']);
    store.close();
  });
});
