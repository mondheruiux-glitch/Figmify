import { describe, expect, it } from 'vitest';
import { organizeSteps, recordStep, stepData } from '../../src/cli/commands/organize.js';
import { loadBlueprint } from '../../src/structure/blueprint.js';
import { populateFrame } from './design-fixture.js';
import { mockFigma, runScript } from './figma-mock.js';
import { kitScene, scene } from './organize-scene.js';

async function organize(x: ReturnType<typeof scene>) {
  const bp = loadBlueprint(x.store, x.run.id, x.config);
  const out: Record<string, Record<string, number>> = {};
  for (const step of organizeSteps(bp)) {
    const { file, data } = stepData(x.store, x.run.id, x.config, step);
    out[step] = recordStep(x.store, x.run.id, step, await runScript(x.figma, file, data));
  }
  return out;
}

describe('organize end to end (mock Figma)', () => {
  it('builds the whole file and is idempotent on rerun', async () => {
    const x = scene();
    const first = await organize(x);
    expect(Object.keys(first)).toEqual([
      'structure',
      'area:a1',
      'area:a2',
      'area:a3',
      'area:a4',
      'sitemap',
      'flows',
      'cover',
    ]);
    expect(x.figma.root.children.map((p) => p.name)).toEqual([
      'Cover',
      'Read me',
      'Site map',
      'Flows',
      '---',
      'Screens',
      '---',
      'Archive',
    ]);
    expect(first['area:a1']).toMatchObject({ named: 1, cards: 1, hotspots: 1, starts: 1 });
    expect(first.flows).toMatchObject({ thumbnails: expect.any(Number) });
    const changelog = () => x.figma.all().find((n) => n.name === 'Changelog')!.children.length;
    // Everything but the Read me changelog lines. A rerun with the same result adds no line.
    const snapshot = () =>
      x.figma
        .all()
        .filter((n) => n.parent?.name !== 'Changelog')
        .map((n) => `${n.type}:${n.name}`)
        .sort();
    const log1 = changelog();
    const before = snapshot();
    const second = await organize(x);

    expect(second).toEqual({ ...first, structure: { ...first.structure, moved: 0 } });
    expect(snapshot()).toEqual(before);
    expect(changelog()).toBe(log1);
    const screens = x.figma.root.children.find((p) => p.name === 'Screens')!;
    expect(screens.children.map((c) => c.name)).toEqual([
      '1 Home',
      '2 Pricing',
      '3 Account',
      '4 Other pages',
    ]);
    expect(screens.flowStartingPoints).toHaveLength(4);
  });

  it('with design on: profile, tokens, bind and components run in order and a rerun changes nothing', async () => {
    const x = scene();
    const config = {
      ...x.config,
      design: { ...x.config.design, tokens: true, components: true, minRepeats: 2 },
    };
    // give every captured frame some real content: a container holding a button
    for (const j of x.store.listJobs(x.run.id).filter((n) => n.nodeId)) {
      const frame = x.figma.all().find((n) => n.id === j.nodeId)!;
      // the way a web-font loader names Inter
      populateFrame(x.figma, frame).text.fontName = { family: '__Inter_a1b2c3', style: 'Normal' };
    }
    const bp = loadBlueprint(x.store, x.run.id, config);
    const steps = organizeSteps(bp, config.design);
    expect(steps.slice(0, 2)).toEqual(['structure', 'profile:a1']);
    const run = async () => {
      const out: Record<string, Record<string, number>> = {};
      for (const step of steps) {
        const { file, data } = stepData(x.store, x.run.id, config, step);
        out[step] = recordStep(x.store, x.run.id, step, await runScript(x.figma, file, data));
      }
      return out;
    };
    const first = await run();
    expect(first.tokens).toMatchObject({ variables: expect.any(Number), textStyles: 1 });
    expect(first['bind:a1']!.bound).toBeGreaterThan(0);
    const buy = x.figma.all().filter((n) => n.type === 'TEXT' && n.characters === 'Buy');
    expect(buy.length).toBeGreaterThan(0);
    for (const t of buy)
      expect([t.fontName, !!t.textStyleId]).toEqual([{ family: 'Inter', style: 'Regular' }, true]);
    expect(x.figma.root.children.map((p) => p.name)).toEqual(
      expect.arrayContaining(['Design tokens', 'Components']),
    );
    const collections = (await x.figma.variables.getLocalVariableCollectionsAsync()).length;
    const components = x.figma.all().filter((n) => n.type === 'COMPONENT').length;
    expect(collections).toBe(2); // primitives and roles
    expect(components).toBeGreaterThan(0);
    await run();
    expect((await x.figma.variables.getLocalVariableCollectionsAsync()).length).toBe(2);
    expect(x.figma.all().filter((n) => n.type === 'COMPONENT').length).toBe(components);
    // spec cards now say how much is linked
    const spec = x.figma.all().find((n) => n.name.startsWith('Spec ·'))!;
    expect(
      spec.findAll((n) => n.type === 'TEXT').some((t) => t.characters.includes('linked to variables')),
    ).toBe(true);
  });

  it('with the kit on: icons, components and swaps run in order, Read me and spec cards mention them, a rerun adds nothing', async () => {
    const x = kitScene();
    const { config } = x;
    const bp = loadBlueprint(x.store, x.run.id, config);
    const steps = organizeSteps(bp, config.design);
    const at = steps.indexOf('kit');
    expect(steps.slice(at - 2, at + 2)).toEqual(['bind:a4', 'icons', 'kit', 'swap:a1']);
    expect(steps.indexOf('foundations')).toBeGreaterThan(steps.indexOf('swap:a4'));
    const run = async () => {
      const out: Record<string, Record<string, number>> = {};
      for (const step of steps) {
        const { file, data } = stepData(x.store, x.run.id, config, step);
        out[step] = recordStep(x.store, x.run.id, step, await runScript(x.figma, file, data));
      }
      return out;
    };
    const first = await run();
    expect(first.kit).toMatchObject({ sets: 1, variants: 2, created: 2 });
    expect(first['swap:a1']).toMatchObject({ swapped: 1, undone: 0 });
    expect(first.icons).toMatchObject({ icons: 1, named: 1 });
    // Section 01: samples bound to what the tokens step made, and one instance of the icon.
    expect(first.foundations).toMatchObject({ icons: 1 });
    expect(first.foundations!.swatches).toBeGreaterThan(0);
    expect(first.foundations!.bound).toBeGreaterThan(0);
    const comps = () => x.figma.all().filter((n) => n.type === 'COMPONENT').length;
    const before = comps();
    const second = await run();
    expect(second.kit).toMatchObject({ variants: 2, created: 0, updated: 0 });
    expect(second['swap:a1']).toMatchObject({ swapped: 0, inside: 1 });
    expect(second.icons).toMatchObject({ created: 0 });
    expect(comps()).toBe(before);
    const cp = x.figma.root.children.find((p) => p.name === 'Components')!;
    const names = cp.children.filter((c) => c.type === 'SECTION').sort((a, b) => a.y - b.y);
    expect(names.map((c) => c.name)).toEqual([
      '01 · Foundations',
      '02 · Icons',
      '03 · Atoms',
      '04 · Molecules',
      '05 · Organisms',
    ]);
    // Foundations is first on the page; every other section is below it, none overlapping.
    const secs = cp.children.filter((c) => c.type === 'SECTION').sort((a, b) => a.y - b.y);
    expect(secs[0]!.name).toBe('01 · Foundations');
    for (let i = 1; i < secs.length; i++)
      expect(secs[i]!.y).toBeGreaterThanOrEqual(secs[i - 1]!.y + secs[i - 1]!.height);
    expect(second.foundations).toMatchObject({ swatches: first.foundations!.swatches });
    expect(x.figma.all().filter((n) => n.name === '01 · Foundations')).toHaveLength(1);
    const texts = x.figma
      .all()
      .filter((n) => n.type === 'TEXT')
      .map((t) => t.characters);
    expect(texts.some((t) => t.startsWith('Components page: atoms, molecules and organisms'))).toBe(true);
    expect(texts).toContain('Uses Button. See the Components page.');
  });
});
