import { describe, expect, it } from 'vitest';
import { organizeSteps, recordStep } from '../../src/cli/commands/organize.js';
import { Store } from '../../src/store/db.js';

describe('organize steps', () => {
  it('orders steps: structure, areas, sitemap, flows, cover', () => {
    const bp = { areas: [{ id: 'a1' }, { id: 'a2' }], flows: [{ id: 'f1' }] } as never;
    expect(organizeSteps(bp)).toEqual(['structure', 'area:a1', 'area:a2', 'sitemap', 'flows', 'cover']);
    expect(organizeSteps({ areas: [{ id: 'a1' }], flows: [] } as never)).toEqual([
      'structure',
      'area:a1',
      'sitemap',
      'flows', // the page says why there are none
      'cover',
    ]);
  });
  it('binds structure results and rejects malformed ones', () => {
    const store = new Store(':memory:');
    const run = store.createRun({ startUrl: 'https://s.test/', fileKey: 'k', fileUrl: 'u', config: {} });
    const res = {
      pages: {
        cover: '1:1',
        readme: '1:2',
        sitemap: '1:3',
        flows: '1:4',
        screens: '1:5',
        archive: '1:6',
        sep1: '1:7',
        sep2: '1:8',
      },
      containers: { 'area:a1': '2:1' },
      moved: 2,
      archived: 0,
      caps: {
        annotations: true,
        categories: true,
        reactions: true,
        devStatus: false,
        export: true,
        thumbnail: true,
      },
      categories: { Screen: 'c1' },
    };
    expect(recordStep(store, run.id, 'structure', res)).toMatchObject({ pages: 8, moved: 2 });
    expect(store.getFigmaNode(run.id, 'page:sitemap')).toBe('1:3');
    expect(store.getFigmaNode(run.id, 'area:a1')).toBe('2:1');
    expect(() => recordStep(store, run.id, 'structure', { pages: 'x' })).toThrow(/LMC-ORG-001|expected/);
  });
});
