import { describe, expect, it } from 'vitest';
import { organizeSteps, recordStep, stepData } from '../../src/cli/commands/organize.js';
import { loadBlueprint } from '../../src/structure/blueprint.js';
import { runScript } from './figma-mock.js';
import { scene } from './organize-scene.js';

type Scene = ReturnType<typeof scene>;

/** The seeded site plus what Phase 3 discovers on a single-page app: a hidden screen, a form and a sign-in dialog. */
function spa() {
  let ids = { vault: '', apply: '' };
  const x = scene(({ store, run, home, pricing }) => {
    const add = (path: string, title: string, ord: number, patch: Record<string, unknown> = {}) => {
      const row = store.upsertRoute(run.id, {
        canonical: `https://s.test${path}`,
        fetchUrl: `https://s.test${path}`,
        depth: 1,
        source: 'link',
        template: path,
        ord,
      });
      store.updateRoute(row.id, { title, httpStatus: 200, ...patch });
      store.ensureJob(run.id, row.id, 'desktop', '', 0);
      return row.id;
    };
    const vault = add('/vault', 'The vault', 10, {
      hidden: true,
      via: [{ route: home, click: { key: '#vault', label: 'Open the vault' } }],
      source: 'click',
    });
    const apply = add('/apply', 'Apply', 11);
    ids = { vault, apply };
    store.addLinks(run.id, [
      {
        from: home,
        to: vault,
        region: 'main',
        cta: true,
        n: 1,
        trigger: 'Open the vault',
        triggerKey: '#vault',
        kind: 'click',
      },
      { from: home, to: apply, region: 'nav', cta: false, n: 1, trigger: 'Apply' },
    ]);
    const adv = (as: string) => ({ advance: { css: '#next' }, as });
    store.upsertState(run.id, apply, {
      key: 'w1',
      name: 'Step 2: Details',
      viewports: null,
      ready: 'full',
      mocks: [],
      steps: [adv('Continue'), { wait: 500 }],
      source: 'auto',
    });
    store.ensureJob(run.id, apply, 'desktop', 'w1', 1);
    store.upsertState(run.id, home, {
      key: 'a1',
      name: 'Sign in',
      viewports: null,
      ready: 'full',
      mocks: [],
      steps: [{ click: { css: '#signin' } }],
      source: 'anonymous',
    });
    store.ensureJob(run.id, home, 'desktop', 'a1', 1);
    void pricing;
  });
  // The structure step reports what the file allows; here, prototype links on or off.
  return { x, ids };
}

async function organize(x: Scene, reactions: boolean) {
  const bp = loadBlueprint(x.store, x.run.id, x.config);
  const out: Record<string, Record<string, number>> = {};
  for (const step of organizeSteps(bp)) {
    const { file, data } = stepData(x.store, x.run.id, x.config, step);
    const result = await runScript(x.figma, file, data);
    if (step === 'structure') (result as { caps: { reactions: boolean } }).caps.reactions = reactions;
    out[step] = recordStep(x.store, x.run.id, step, result);
  }
  return out;
}

describe('flows and prototype links (mock Figma)', () => {
  it('Flows has every kind of flow, each step has a frame, and each step but the last says what to do', async () => {
    const { x } = spa();
    const bp = loadBlueprint(x.store, x.run.id, x.config);
    expect(bp.flows.map((f) => f.name)).toEqual([
      'Evaluate and sign up',
      'Apply form (2 steps)',
      'Sign in',
      'Open The vault',
    ]);
    await organize(x, true);
    const data = stepData(x.store, x.run.id, x.config, 'flows').data as unknown as {
      flows: Array<{
        name: string;
        rows: Array<{ steps: Array<{ nodeId: string | null; action: string | null }> }>;
      }>;
    };
    const flows = data.flows;
    expect(flows.map((f) => f.name)).toEqual([
      'F1 Evaluate and sign up',
      'F2 Apply form (2 steps)',
      'F3 Sign in',
      'F4 Open The vault',
    ]);
    for (const f of flows)
      for (const row of f.rows) {
        expect(row.steps.every((s) => s.nodeId)).toBe(true);
        expect(row.steps.slice(0, -1).every((s) => s.action)).toBe(true);
        expect(row.steps.at(-1)!.action).toBeNull();
      }
    expect(flows[1]!.rows[0]!.steps.map((s) => s.action)).toEqual(['Click "Continue"', null]);
    expect(flows[3]!.rows[0]!.steps.map((s) => s.action)).toEqual(['Click "Open the vault"', null]);
  });

  it('lists every captured page no flow passes through, with how to get to it, and links it', async () => {
    const { x } = spa();
    await organize(x, true);
    const bp = loadBlueprint(x.store, x.run.id, x.config);
    const { data } = stepData(x.store, x.run.id, x.config, 'flows');
    const { others } = data as unknown as { others: Array<{ title: string; how: string; nodeId: string }> };
    const inFlow = new Set(bp.flows.flatMap((f) => f.steps.map((s) => s.route)));
    const captured = new Set(x.store.listJobs(x.run.id).flatMap((j) => (j.nodeId ? [j.routeId] : [])));
    expect(others.length).toBeGreaterThan(0);
    expect(others).toHaveLength([...captured].filter((id) => !inFlow.has(id)).length);
    expect(others.every((o) => o.how && o.nodeId)).toBe(true);
    const section = x.figma.all().find((n) => n.name === 'Other screens')!;
    expect(section.findAll((n) => n.characters === others[0]!.title)).toHaveLength(1);
    expect(x.store.getFigmaNode(x.run.id, 'flow:others')).toBe(section.id);
    expect(bp.flows.some((f) => /hidden/i.test(f.name))).toBe(false);
  });

  /** Home's facts: the link to Pricing plus the boxes of two controls that are not links. */
  function withTriggers(x: Scene) {
    const job = x.store.listJobs(x.run.id).find((j) => j.routeId === x.home && j.stateKey === '')!;
    const facts = x.store.getScreenFacts(job.id)!;
    x.store.setScreenFacts(x.run.id, job.id, {
      ...facts,
      triggers: [
        { key: '#vault', x: 200, y: 300, w: 160, h: 40 },
        { key: '#signin', x: 1200, y: 20, w: 80, h: 30 },
        { key: '#not-recorded', x: 10, y: 10, w: 10, h: 10 },
      ],
    });
    return job;
  }
  const spots = (x: Scene) =>
    x.figma
      .all()
      .filter((n) => n.name.startsWith('hotspot → '))
      .map((n) => ({
        label: n.name.slice('hotspot → '.length),
        to: (n.reactions[0] as { actions: Array<{ destinationId: string }> }).actions[0]!.destinationId,
      }));
  const frameOf = (x: Scene, route: string, state = '') =>
    x.store.listJobs(x.run.id).find((j) => j.routeId === route && j.stateKey === state)!.nodeId!;

  it('wires links, click buttons and state openers as a prototype, and names flow starting points', async () => {
    const { x, ids } = spa();
    withTriggers(x);
    const result = await organize(x, true);
    const areaResults = Object.entries(result).filter(([k]) => k.startsWith('area:'));
    const total = areaResults.reduce((n, [, v]) => n + v.hotspots!, 0);
    const found = spots(x);
    // Link to Pricing, the vault button and the sign-in opener; the control with no recorded edge gets none.
    expect(found).toHaveLength(3);
    expect(total).toBe(found.length);
    expect(found.map((f) => f.to).sort()).toEqual(
      [frameOf(x, x.pricing), frameOf(x, ids.vault), frameOf(x, x.home, 'a1')].sort(),
    );
    const starts = x.figma
      .all()
      .flatMap(
        (n) =>
          (n as { flowStartingPoints?: Array<{ name: string; nodeId: string }> }).flowStartingPoints ?? [],
      );
    // One starting point per frame: F3 and F4 also begin on Home, whose frame F1 already starts.
    expect(starts.map((s) => s.name)).toEqual(
      expect.arrayContaining(['F1 Evaluate and sign up', 'F2 Apply form (2 steps)']),
    );
    expect(starts.find((s) => s.name === 'F1 Evaluate and sign up')!.nodeId).toBe(frameOf(x, x.home));
    expect(new Set(starts.map((s) => s.nodeId)).size).toBe(starts.length);
  });

  it('changes nothing about the screens and says so in the Read me when the file has no prototype links', async () => {
    const { x } = spa();
    withTriggers(x);
    const result = await organize(x, false);
    expect(spots(x)).toEqual([]);
    expect(Object.entries(result).every(([k, v]) => !k.startsWith('area:') || v.hotspots === 0)).toBe(true);
    const texts = x.figma
      .all()
      .filter((n) => n.type === 'TEXT')
      .map((n) => (n as unknown as { characters: string }).characters);
    expect(texts.some((t) => t.startsWith('Prototype links were not available'))).toBe(true);
  });
});
