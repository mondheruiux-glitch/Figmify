import { describe, expect, it } from 'vitest';
import {
  blueprintSummary,
  buildBlueprint,
  loadBlueprint,
  routeInfos,
  titleFor,
  validateBlueprint,
} from '../../src/structure/blueprint.js';
import { seedRun } from './seed-run.js';

describe('blueprint', () => {
  it('builds an adaptive blueprint from facts', () => {
    const { store, run, config, home, pricing, login } = seedRun();
    const bp = buildBlueprint(store, run.id, config);
    expect(bp.kind).toBe('saas');
    expect(bp.layout).toBe('single');
    expect(bp.areas[0]).toMatchObject({ name: 'Home', routes: [home] });
    expect(bp.areas[1]).toMatchObject({ name: 'Pricing', routes: [pricing] });
    expect(bp.roles[login]).toBe('auth');
    const evaluate = bp.flows.find((f) => f.name === 'Evaluate and sign up')!;
    expect(evaluate.steps.map((s) => s.route)).toEqual([home, pricing, login]);
  });
  it('folds links to sampled-out pages into their kept template page', () => {
    const { store, run, home, blogA } = seedRun();
    expect(routeInfos(store, run.id).edges).toContainEqual(
      expect.objectContaining({ from: home, to: blogA }),
    );
  });
  it('switches to one page per area for large runs', () => {
    const { store, run, config } = seedRun();
    expect(
      buildBlueprint(store, run.id, { ...config, organize: { ...config.organize, singlePageMax: 2 } }).layout,
    ).toBe('per-area');
  });
  it('rejects edits that lose routes or reference unknown ones', () => {
    const { store, run, config } = seedRun();
    const bp = buildBlueprint(store, run.id, config);
    expect(() => validateBlueprint({ ...bp, areas: bp.areas.slice(1) }, store, run.id)).toThrow(
      /LMC-BLU-001/,
    );
    expect(() =>
      validateBlueprint(
        {
          ...bp,
          flows: [
            {
              id: 'f1',
              name: 'X',
              steps: [
                { route: 'r_nope', state: '' },
                { route: 'r_x', state: '' },
              ],
            },
          ],
        },
        store,
        run.id,
      ),
    ).toThrow(/LMC-BLU-001/);
    expect(() => validateBlueprint({ ...bp, version: 2 }, store, run.id)).toThrow(/LMC-BLU-001/);
    // What a visitor does between two steps: a label of at most 60 characters.
    const [a, b] = bp.areas[0]!.routes;
    const flowWith = (label: string) => ({
      ...bp,
      flows: [
        {
          id: 'f1',
          name: 'Try',
          steps: [
            { route: a!, state: '', action: { kind: 'click', label } },
            { route: b ?? a!, state: '' },
          ],
        },
      ],
    });
    expect(validateBlueprint(flowWith('Open the vault'), store, run.id).flows[0]!.steps[0]!.action).toEqual({
      kind: 'click',
      label: 'Open the vault',
    });
    expect(() => validateBlueprint(flowWith('x'.repeat(61)), store, run.id)).toThrow(/LMC-BLU-001/);
    const renamed = { ...bp, areas: bp.areas.map((a, i) => (i === 1 ? { ...a, name: 'Plans' } : a)) };
    expect(validateBlueprint(renamed, store, run.id).areas[1]!.name).toBe('Plans');
  });
  it('stores the auto blueprint once and keeps edits', () => {
    const { store, run, config, home } = seedRun();
    const first = loadBlueprint(store, run.id, config);
    expect(store.getBlueprint(run.id)!.source).toBe('auto');
    store.setBlueprint(run.id, 'edited', { ...first, notes: { [home]: 'Hero video autoplays' } });
    expect(loadBlueprint(store, run.id, config).notes).toEqual({ [home]: 'Hero video autoplays' });
  });
  it('summarizes with codes and short titles only', () => {
    const { store, run, config } = seedRun();
    const s = blueprintSummary(buildBlueprint(store, run.id, config), store, run.id);
    expect(s.areas[0]!.routes[0]).toEqual({
      id: expect.any(String),
      code: '1.01',
      title: 'Lamps',
      template: '/',
      role: 'home',
    });
    expect(s.flows[0]!.steps[0]).toBe('1.01');
    expect(JSON.stringify(s).length).toBeLessThan(4000);
  });
  it('names pages that share one title from their URL instead', () => {
    const { store, run, pricing, login } = seedRun();
    store.updateRoute(pricing, { title: 'Lamps' }); // same title as home and as login below
    store.updateRoute(login, { title: 'Lamps' });
    const row = (id: string) => store.getRoute(id);
    expect(titleFor(store, row(pricing))).toBe('');
    expect(titleFor(store, row(login))).toBe('');
    const home = store.listRoutes(run.id, 'keep').find((r) => r.canonical === 'https://s.test/')!;
    expect(titleFor(store, home)).toBe('Lamps'); // home keeps the site name
  });
});
