import { describe, expect, it } from 'vitest';
import { buildRunConfig } from '../../src/config/load.js';
import { simhash64 } from '../../src/discover/fingerprint.js';
import { planJobs, planStateJobs } from '../../src/plan.js';
import { Store } from '../../src/store/db.js';

const config = buildRunConfig({
  url: 'https://example.com/',
  figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
  authorized: true,
  viewports: 'desktop,mobile',
});
const words = (of: string) => simhash64(Array.from({ length: 8 }, (_, i) => `A|${of} ${i}|/${of}/${i}`));

/** A run of `pages` kept pages; `states` says what opens on page `n`. */
function plan(pages: number, states: (n: number) => Array<{ name: string; region?: string; of: string }>) {
  const store = new Store(':memory:');
  const run = store.createRun({
    startUrl: config.startUrl,
    fileKey: config.figma.fileKey,
    fileUrl: config.figma.fileUrl,
    config,
  });
  for (let n = 0; n < pages; n++) {
    const url = `https://example.com/p${n}`;
    const route = store.upsertRoute(run.id, {
      canonical: url,
      fetchUrl: url,
      depth: 0,
      source: 'link',
      template: `/p${n}`,
      ord: n,
    });
    store.updateRoute(route.id, { status: 'keep' });
    for (const [i, s] of states(n).entries())
      store.upsertState(run.id, route.id, {
        key: `s_${i}`,
        name: s.name,
        viewports: ['desktop', 'mobile'],
        ready: 'full',
        mocks: [],
        steps: [],
        source: 'auto',
        shared: s.region
          ? Object.fromEntries(
              ['desktop', 'mobile'].map((vp) => [vp, { region: s.region!, content: words(s.of) }]),
            )
          : null,
      });
  }
  planJobs(store, run.id, config);
  const planned = planStateJobs(store, run.id, config);
  const coverage = store.listCoverage(run.id).filter((c) => c.reason === 'shared');
  store.close();
  return { ...planned, coverage };
}

describe('a header or footer control on many pages', () => {
  it('is captured on the first page only, once per size, and the rest are listed as the same', () => {
    const r = plan(15, () => [{ name: 'Menu: Products', region: 'header', of: 'products' }]);
    expect([r.jobs, r.shared]).toEqual([2, 28]);
    expect(r.coverage.map((c) => c.label)).toEqual([
      'Menu: Products · Desktop 1440',
      'Menu: Products · Mobile 390',
    ]);
    expect(r.coverage[0]!.detail?.note).toBe('same as on /p0; not repeated on 14 other pages');
  });

  it('is never merged when it opens part of the page itself, even under the same name', () => {
    const r = plan(2, () => [{ name: 'Open: Details', of: 'details' }]);
    expect([r.jobs, r.shared]).toEqual([4, 0]);
  });

  it('keeps its own screen on a page where it holds something else', () => {
    const r = plan(3, (n) => [
      { name: 'Menu: Products', region: 'header', of: n === 1 ? 'something-else' : 'products' },
    ]);
    expect([r.jobs, r.shared]).toEqual([4, 2]);
  });

  it('is not merged with a control of the same name in another part of the page', () => {
    const r = plan(2, (n) => [{ name: 'Menu: More', region: n ? 'footer' : 'header', of: 'more' }]);
    expect([r.jobs, r.shared]).toEqual([4, 0]);
  });
});
