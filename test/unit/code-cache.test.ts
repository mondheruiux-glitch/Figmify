import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  changedSteps,
  organizeBatches,
  organizeScript,
  organizeSteps,
  recordStep,
} from '../../src/cli/commands/organize.js';
import { renderStep } from '../../src/figma/organizer.js';
import { hotspotsFor, layoutBreakpoints } from '../../src/structure/spec.js';
import { loadBlueprint } from '../../src/structure/blueprint.js';
import { mockFigma, type MockFigma } from './figma-mock.js';
import { scene } from './organize-scene.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = async (figma: MockFigma, code: string): Promise<any> =>
  vm.runInNewContext(`(async () => { ${code} })()`, { figma, Uint8Array });

describe('code cache', () => {
  const data = { runId: 'r', pageId: '0:0', items: [1, 2, 3] };

  it('stores the engine on the first run and rebuilds it from the file afterwards', async () => {
    const figma = mockFigma();
    const first = renderStep('figma/profile.js', data, false);
    const again = renderStep('figma/profile.js', data, true);
    expect(again.hash).toBe(first.hash);
    expect(again.code.length).toBeLessThan(first.code.length / 2);
    expect(again.code.match(/^const DATA = (.*);$/m)?.[1]).toBe(JSON.stringify(data));

    // a loader in a file without the engine changes nothing and says so
    expect(await run(figma, again.code)).toEqual({ lmcapMissingCode: first.hash });

    await run(figma, first.code).catch(() => null); // the engine may fail on this bare file; it is stored first
    expect(figma.root.getSharedPluginData('lmcap', `code:${first.hash}`)).toMatch(/^async function __m\(\)/);
  });

  it('gives the same result through the loader as the full script', async () => {
    const x1 = scene();
    const bp = loadBlueprint(x1.store, x1.run.id, x1.config);
    const step = organizeSteps(bp)[0]!; // structure
    const full = organizeScript(x1.store, x1.run.id, x1.config, step);
    expect(full).toContain('setSharedPluginData(');
    const a = await run(x1.figma, full);
    recordStep(x1.store, x1.run.id, step, a);
    // the store now knows the file holds the structure engine: the next script is the loader
    const loader = organizeScript(x1.store, x1.run.id, x1.config, step);
    expect(loader).toContain('new Function(');
    expect(loader.length).toBeLessThan(full.length);
    // a rerun through the loader does the same work: structure is idempotent
    const b = await run(x1.figma, loader);
    expect(b.pages).toEqual(a.pages);
  });

  it('forgets the engine when the file lost it, and sends it again', async () => {
    const x = scene();
    const step = 'structure';
    const first = organizeScript(x.store, x.run.id, x.config, step);
    recordStep(x.store, x.run.id, step, await run(x.figma, first));
    const loader = organizeScript(x.store, x.run.id, x.config, step);
    const empty = mockFigma(); // another file: no engine there
    const r = await run(empty, loader);
    expect(() => recordStep(x.store, x.run.id, step, r)).toThrow(/LMC-ORG-005/);
    expect(organizeScript(x.store, x.run.id, x.config, step)).toContain('setSharedPluginData(');
    expect(organizeScript(x.store, x.run.id, x.config, step, { withCode: true })).not.toContain(
      'new Function(',
    );
  });
});

describe('changed steps', () => {
  it('lists a step again only when its data changed since it ran; structure always', async () => {
    const x = scene();
    const bp = loadBlueprint(x.store, x.run.id, x.config);
    const steps = organizeSteps(bp);
    for (const step of steps) {
      const code = organizeScript(x.store, x.run.id, x.config, step);
      recordStep(x.store, x.run.id, step, await run(x.figma, code));
    }
    expect(changedSteps(x.store, x.run.id, x.config, steps)).toEqual(['structure']);
    // a dev note on one route changes that area's data only
    const raw = loadBlueprint(x.store, x.run.id, x.config);
    const route = raw.areas[0]!.routes[0]!;
    x.store.setBlueprint(x.run.id, 'edited', { ...raw, notes: { ...raw.notes, [route]: 'Check the hero' } });
    const changed = changedSteps(x.store, x.run.id, x.config, steps);
    expect(changed).toContain(`area:${raw.areas[0]!.id}`);
    expect(changed.length).toBeLessThan(steps.length);
  });
});

describe('batches with a lead', () => {
  it('runs the first parallel step alone when its code is not in the file yet', () => {
    const steps = ['structure', 'area:a1', 'area:a2', 'area:a3', 'sitemap'];
    expect(organizeBatches(steps, 'per-area', () => true)).toEqual([
      ['structure'],
      ['area:a1'],
      ['area:a2', 'area:a3'],
      ['sitemap'],
    ]);
    expect(organizeBatches(steps, 'per-area', () => false)).toEqual([
      ['structure'],
      ['area:a1', 'area:a2', 'area:a3'],
      ['sitemap'],
    ]);
  });
});

describe('smaller area data', () => {
  it('drops hotspots outside the frame (closed drawers, off-screen menus)', () => {
    const facts = {
      docW: 768,
      docH: 2000,
      links: [
        { href: 'https://s.test/a', x: -314, y: 126, w: 295, h: 46, region: 'nav' },
        { href: 'https://s.test/b', x: 700, y: 10, w: 120, h: 20, region: 'nav' },
        { href: 'https://s.test/c', x: 20, y: 300, w: 100, h: 20, region: 'main' },
      ],
    } as unknown as Parameters<typeof hotspotsFor>[0];
    expect(hotspotsFor(facts, 768, () => '9:1', 40).map((h) => h.label)).toEqual(['/c']);
  });

  it('reads min/max pairs one pixel apart as one breakpoint', () => {
    expect(layoutBreakpoints([769, 640, 641, 768, 1024, 375])).toEqual([375, 640, 768, 1024]);
    expect(layoutBreakpoints(null)).toEqual([]);
  });
});

describe('page names', () => {
  it('shows the blueprint title for a page, and refuses one for an unknown page', async () => {
    const { routeTitle } = await import('../../src/figma/organize-data.js');
    const x = scene();
    const raw = loadBlueprint(x.store, x.run.id, x.config);
    const home = raw.areas[0]!.routes[0]!;
    const before = routeTitle(x.store, home);
    x.store.setBlueprint(x.run.id, 'edited', { ...raw, titles: { [home]: 'Islam channel Streaming App' } });
    expect(routeTitle(x.store, home)).toBe('Islam channel Streaming App');
    expect(before).not.toBe('Islam channel Streaming App');
    x.store.setBlueprint(x.run.id, 'edited', { ...raw, titles: { 'nope:9': 'x' } });
    expect(() => loadBlueprint(x.store, x.run.id, x.config)).toThrow(/LMC-BLU-001/);
  });
});
