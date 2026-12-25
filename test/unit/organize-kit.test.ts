import { describe, expect, it } from 'vitest';
import { recordStep, stepData } from '../../src/cli/commands/organize.js';
import { runScript, type N } from './figma-mock.js';
import { kitScene } from './organize-scene.js';

const GREEN = '#00c685';
/** The Button of the scene, built, with ways to change what the site shows and build again. */
async function built() {
  const x = kitScene();
  const step = async (name: string, extra: object = {}) => {
    const { file, data } = stepData(x.store, x.run.id, x.config, name);
    return runScript(x.figma, file, { ...(JSON.parse(JSON.stringify(data)) as object), ...extra });
  };
  recordStep(x.store, x.run.id, 'structure', await step('structure'));
  const page = () => x.figma.root.children.find((p) => p.name === 'Components')!;
  const change = (edit: (ui: any) => void) => {
    const job = x.store.listJobs(x.run.id).find((j) => j.routeId === x.home)!;
    const facts = structuredClone(x.store.getScreenFacts(job.id)!);
    edit(facts.ui);
    x.store.setScreenFacts(x.run.id, job.id, facts);
  };
  const variants = () =>
    page()
      .findAll((n) => n.type === 'COMPONENT' && !!n.getSharedPluginData('lmcap', 'kitVariant'))
      .map((n) => n);
  const home = () => {
    const job = x.store.listJobs(x.run.id).find((j) => j.routeId === x.home)!;
    return x.figma.all().find((n) => n.id === job.nodeId)!;
  };
  const out = await step('kit');
  return { ...x, step, page, change, variants, home, out };
}
const fillOf = (n: N) => {
  const c = (n.fills as Array<{ color: { r: number; g: number; b: number } }>)[0]!.color;
  return (
    '#' +
    [c.r, c.g, c.b]
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
};

describe('figma/kit', () => {
  it('builds a set in Auto Layout with named layers, a label property and its states', async () => {
    const f = await built();
    expect(f.out).toMatchObject({ sets: 1, variants: 2, created: 2, missing: [] });
    const set = f.page().findOne((n) => n.type === 'COMPONENT_SET')!;
    expect(set.name).toBe('Button');
    expect(set.children.map((c) => [c.name, c.layoutMode, c.layoutSizingHorizontal, fillOf(c)])).toEqual([
      ['State=Default', 'HORIZONTAL', 'HUG', GREEN],
      ['State=Hover', 'HORIZONTAL', 'HUG', '#00a870'],
    ]);
    const defs = set.componentPropertyDefinitions as Record<string, { type: string }>;
    const label = Object.keys(defs).find((k) => k.startsWith('Label#'))!;
    for (const c of set.children) {
      expect(c.children.map((k) => k.name)).toEqual(['Label']);
      expect(c.children[0]!.componentPropertyReferences).toEqual({ characters: label });
    }
  });

  it('puts one board per component in the section of its level, and says what the site does not have', async () => {
    const f = await built();
    expect(
      f
        .page()
        .children.filter((c) => c.type === 'SECTION')
        .map((c) => c.name),
    ).toEqual(['03 · Atoms', '04 · Molecules', '05 · Organisms']);
    const board = f.page().findOne((n) => n.getSharedPluginData('lmcap', 'kitBoard') === 'button')!;
    const said = board.findAll((n) => n.type === 'TEXT').map((t) => t.characters);
    for (const t of ['Sizes', 'Anatomy', 'Properties', 'Do', 'Do not', 'States', 'Accessibility', 'Used in'])
      expect(said).toContain(t);
    expect(said).toContain('Not on site: Focus, Pressed, Disabled');
    const absent = f.page().findAll((n) => n.name === 'Not on this site' && n.type === 'FRAME');
    expect(absent).toHaveLength(3);
  });

  it('changes a component in place, so its instances stay', async () => {
    const f = await built();
    await f.step('swap:a1');
    const inst = f.home().findOne((n) => n.type === 'INSTANCE')!;
    const ids = f.variants().map((n) => n.id);
    f.change((ui) => {
      ui.els[0].style.bg = ui.els[0].tree.bg = '#123456';
    });
    expect(await f.step('kit')).toMatchObject({ created: 0, updated: 1 });
    expect(f.variants().map((n) => n.id)).toEqual(ids);
    expect(fillOf(inst.mainComponent as N)).toBe('#123456');
  });

  it('removes what the site no longer has, but never what a screen uses', async () => {
    const f = await built();
    await f.step('swap:a1');
    f.change((ui) => {
      ui.states = {};
      ui.els[0].kind = 'tag';
      ui.els[0].group = 'tag:p';
    });
    const out = await f.step('kit');
    expect(out).toMatchObject({ created: 1, kept: 1, removed: 0 });
    f.home()
      .findOne((n) => n.type === 'INSTANCE')!
      .remove();
    expect(await f.step('kit')).toMatchObject({ created: 0, kept: 0, removed: 1 });
    expect(f.page().findAll((n) => n.type === 'COMPONENT_SET')).toHaveLength(0);
  });

  it('refuses to start over while screens use the components, unless forced', async () => {
    const f = await built();
    await f.step('swap:a1');
    expect(await f.step('kit', { rebuild: true })).toMatchObject({ refused: 1 });
    expect(f.variants()).toHaveLength(2);
    expect(await f.step('kit', { rebuild: true, force: true })).toMatchObject({ created: 2 });
  });

  it('removes the sections an older version made', async () => {
    const f = await built();
    const old = f.figma.createSection();
    old.name = 'Buttons';
    old.setSharedPluginData('lmcap', 'kitSection', 'Buttons');
    f.page().appendChild(old);
    await f.step('kit');
    expect(f.page().children.some((c) => c.name === 'Buttons')).toBe(false);
  });
});

describe('figma/swap.js', () => {
  it('puts an instance in place of the layer, with its own words', async () => {
    const f = await built();
    const text = f.home().findOne((n) => n.type === 'TEXT')!;
    text.characters = 'Pay';
    expect(await f.step('swap:a1')).toEqual({ swapped: 1, inside: 0, undone: 0, notFound: 0 });
    const inst = f.home().findOne((n) => n.type === 'INSTANCE')!;
    expect(inst.findOne((n) => n.type === 'TEXT')!.characters).toBe('Pay');
    expect([inst.width, inst.height]).toEqual([120, 40]);
    expect(await f.step('swap:a1')).toEqual({ swapped: 0, inside: 1, undone: 0, notFound: 0 });
  });

  it('leaves the layer as it was when something would move or go missing', async () => {
    const f = await built();
    const button = f.home().findOne((n) => n.name === 'Button')!;
    const extra = f.figma.createText();
    extra.fontName = { family: 'Inter', style: 'Regular' };
    extra.fontSize = 14;
    extra.characters = 'new';
    button.appendChild(extra);
    expect(await f.step('swap:a1')).toMatchObject({ swapped: 0, undone: 1 });
    expect(f.home().findAll((n) => n.type === 'INSTANCE')).toHaveLength(0);
    expect(button.removed).toBe(false);
    expect(button.visible).not.toBe(false);

    extra.remove();
    button.findOne((n) => n.type === 'TEXT')!.y = 0; // 10 px higher than in the component
    expect(await f.step('swap:a1')).toMatchObject({ swapped: 0, undone: 1 });
  });

  it('counts an element whose layer is gone', async () => {
    const f = await built();
    f.home()
      .findOne((n) => n.name === 'Button')!
      .remove();
    expect(await f.step('swap:a1')).toMatchObject({ swapped: 0, notFound: 1 });
  });
});
