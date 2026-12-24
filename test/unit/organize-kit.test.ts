import { describe, expect, it } from 'vitest';
import { mockFigma, runScript, type MockFigma, type N } from './figma-mock.js';
import { gridData, gridOf } from '../../src/design/kit-grid.js';
import type { KitSet } from '../../src/design/kit-types.js';

const solid = (r: number, g: number, b: number, opacity = 1) => ({
  type: 'SOLID',
  color: { r, g, b },
  opacity,
});
const GREEN = solid(0, 198 / 255, 133 / 255);

function label(figma: MockFigma, chars: string, family = 'Inter') {
  const t = figma.createText();
  t.characters = chars;
  t.fontName = { family, style: 'Regular' };
  t.fontSize = 15;
  t.fills = [solid(0, 0, 0)];
  return t;
}
/** A captured "button": a frame at a page position with a text child. */
function button(figma: MockFigma, x: number, y: number, text: string, family = 'Inter') {
  const b = figma.createFrame();
  b.name = 'Container';
  b.x = x;
  b.y = y;
  b.resize(120, 40);
  b.fills = [GREEN];
  b.appendChild(label(figma, text, family));
  return b;
}
const box = (x: number, y: number) => ({ x, y, w: 120, h: 40 });

/** The documentation pieces the user keeps on the "for claude" page: frames with named text layers. */
function pieces(figma: MockFigma) {
  const page = figma.createPage();
  const out: Record<string, string> = {};
  const make = (name: string, texts: string[], w: number) => {
    const f = figma.createFrame();
    f.name = name;
    f.resize(w, 40);
    for (const t of texts) {
      const x = label(figma, t);
      x.name = t;
      f.appendChild(x);
    }
    page.appendChild(f);
    out[name] = f.id;
  };
  make('category header', ['Title', 'Count', 'Description'], 1030);
  make('group divider', ['Title'], 1030);
  make('component block title', ['Title', 'Description'], 1030);
  make('row label', ['Label'], 150);
  make('column label', ['Label'], 160);
  make('surface light', [], 880);
  make('surface dark', [], 880);
  return out;
}

function setup(opts: { family?: string } = {}) {
  const figma = mockFigma();
  const screens = figma.createPage();
  const comps = figma.createPage();
  const frame = figma.createFrame();
  frame.resize(1440, 900);
  screens.appendChild(frame);
  frame.appendChild(button(figma, 100, 200, 'Get a quote', opts.family));
  frame.appendChild(button(figma, 100, 300, 'Sold out', opts.family));
  const nav = figma.createFrame();
  nav.x = 0;
  nav.y = 0;
  nav.resize(1440, 72);
  nav.appendChild(label(figma, 'Home'));
  frame.appendChild(nav);
  const variant = (key: string, y: number, extra: Record<string, unknown> = {}) => ({
    key,
    props: Object.fromEntries(key.split(', ').map((p) => p.split('='))),
    src: { frameId: frame.id, box: box(100, y) },
    label: 'Go',
    ...extra,
  });
  const buttons = {
    key: 'button',
    category: 'Buttons',
    name: 'Button',
    description: 'Used 2 times on 1 screens.',
    uses: 2,
    screens: 1,
    variants: [
      variant('Type=Primary, State=Default', 200),
      variant('Type=Primary, State=Hover', 200, { delta: { bg: '#00a870' } }),
      variant('Type=Primary, State=Disabled', 300),
    ],
  };
  const navbar = {
    key: 'navbar',
    category: 'Navigation',
    name: 'Navigation / Bar',
    description: 'Used on 1 screens.',
    uses: 1,
    screens: 1,
    variants: [
      {
        key: 'Breakpoint=Desktop, Menu=Closed',
        props: { Breakpoint: 'Desktop', Menu: 'Closed' },
        src: { frameId: frame.id, box: { x: 0, y: 0, w: 1440, h: 72 } },
        label: 'Navigation',
      },
    ],
  };
  const piecesIds = pieces(figma);
  const levelOf = (s: { key: string }) => (s.key === 'navbar' ? 'Organisms' : 'Atoms');
  const data = (kit: unknown[] = [navbar, buttons], extra = {}) => ({
    mode: 'kit',
    runId: 'r',
    pageId: comps.id,
    palette: { light: '#ffffff', dark: '#061510' },
    pieces: piecesIds,
    levels: [],
    kit: {
      version: 1,
      sets: (kit as KitSet[]).map((s) => ({
        ...s,
        level: levelOf(s),
        group: s.category,
        grid: gridData(gridOf(s)),
      })),
    },
    colorVars: {},
    ...extra,
  });
  return { figma, frame, comps, data, buttons, navbar, variant };
}
const sets = (comps: N) => comps.findAll((n) => n.type === 'COMPONENT_SET');

describe('figma/kit.js', () => {
  it('builds sets from captured layers, with state variants from the CSS deltas', async () => {
    const { figma, comps, frame, data } = setup();
    const out = await runScript(figma, 'figma/kit.js', data());
    expect(out).toMatchObject({ sets: 2, variants: 4, states: 1, labels: 2, missing: [] });
    const btn = sets(comps).find((s) => s.name === 'Button')!;
    expect(btn.children.map((c) => c.name)).toEqual([
      'Type=Primary, State=Default',
      'Type=Primary, State=Hover',
      'Type=Primary, State=Disabled',
    ]);
    const fillOf = (c: N) => (c.fills[0] as { color: { g: number } }).color.g;
    expect(fillOf(btn.children[0]!)).toBeCloseTo(198 / 255);
    expect(fillOf(btn.children[1]!)).toBeCloseTo(168 / 255); // #00a870
    expect(btn.description).toBe('Used 2 times on 1 screens.');
    expect(frame.children).toHaveLength(3); // the screen is untouched
    expect(frame.children[0]!.getSharedPluginData('lmcap', 'kit')).toBe('button'); // source is marked
  });

  it('draws plain pieces when the file has no template page, and leaves no stray frame', async () => {
    const { figma, comps, data } = setup();
    const loose = () => figma.all().filter((n) => n.name === 'row label' && n.parent?.type === 'PAGE').length;
    const before = loose(); // the template page of the fixture
    const out = await runScript(figma, 'figma/kit.js', data(undefined, { pieces: {} }));
    expect(out).toMatchObject({ sets: 2, variants: 4, missing: [] });
    const heads = comps.findAll((n) => n.name === 'category header');
    expect(heads.length).toBeGreaterThan(0);
    expect(heads[0]!.findAll((n) => n.type === 'TEXT').map((n) => n.name)).toEqual([
      'Title',
      'Count',
      'Description',
    ]);
    // the plain originals are removed: nothing sits loose on the page next to the Sections
    expect(loose()).toBe(before);
  });

  it('adds one editable Label property per set and points every variant text at it', async () => {
    const { figma, comps, data } = setup();
    await runScript(figma, 'figma/kit.js', data());
    const btn = sets(comps).find((s) => s.name === 'Button')!;
    const keys = Object.keys(btn.componentPropertyDefinitions as object);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^Label#/);
    for (const v of btn.children) {
      const t = v.findAll((n) => n.type === 'TEXT')[0]!;
      expect((t.componentPropertyReferences as { characters: string }).characters).toBe(keys[0]);
    }
  });

  it('skips the Label property when a font is not installed, and still builds the set', async () => {
    const { figma, comps, data } = setup({ family: 'Instrument Serif' });
    const out = await runScript(figma, 'figma/kit.js', data());
    expect(out.labels).toBe(1); // only the navigation bar (Inter) got one
    expect(sets(comps).find((s) => s.name === 'Button')!.children).toHaveLength(3);
  });

  it('links state colours to the token variable', async () => {
    const { figma, comps, data } = setup();
    const col = figma.variables.createVariableCollection('c');
    const v = figma.variables.createVariable('brand/dark', col, 'COLOR') as { id: string };
    const out = await runScript(figma, 'figma/kit.js', data(undefined, { colorVars: { '#00a870': v.id } }));
    expect(out.states).toBe(1);
    const hover = sets(comps).find((s) => s.name === 'Button')!.children[1]!;
    expect(
      (hover.fills[0] as { boundVariables?: { color?: { id: string } } }).boundVariables!.color!.id,
    ).toBe(v.id);
  });

  it('lays each category out like the iOS kit: header, block title, then a board with labels, bands and cells', async () => {
    const { figma, comps, data } = setup();
    const out = await runScript(figma, 'figma/kit.js', data());
    const sections = comps.children.filter((c) => c.type === 'SECTION');
    expect(sections.map((s) => s.name)).toEqual(['Navigation', 'Buttons']);
    expect(sections[0]!.y).toBeLessThan(sections[1]!.y);
    const buttons = sections[1]!;
    const texts = (n: N) => n.findAll((t) => t.type === 'TEXT').map((t) => t.characters);
    const header = buttons.children.find((c) => c.name === 'category header')!;
    expect(texts(header)).toEqual(['Buttons', '1 component', 'Atoms']);
    const title = buttons.children.find((c) => c.name === 'component block title')!;
    expect(texts(title)[0]).toBe('Button');
    const board = buttons.children.find((c) => c.name === 'Button · Component + Labels')!;
    expect(board.y).toBeGreaterThan(title.y + title.height);
    // columns: one label per state, in the usual order
    expect(board.children.filter((c) => c.name === 'column label').flatMap(texts)).toEqual([
      'Default',
      'Hover',
      'Disabled',
    ]);
    expect(out.bands).toBeGreaterThan(0);
    // variants sit at their own cells, left to right by state, and do not overlap
    const set = sets(comps).find((s) => s.name === 'Button')!;
    expect(set.parent).toBe(board);
    const at = (state: string) => set.children.find((c) => c.name.endsWith(`State=${state}`))!;
    expect(at('Default').x).toBeLessThan(at('Hover').x);
    expect(at('Hover').x).toBeLessThan(at('Disabled').x);
    expect(at('Default').y).toBe(at('Hover').y);
    expect(at('Default').x).toBeGreaterThanOrEqual(150);
  });

  it('paints each band with the site palette, light rows before dark rows', async () => {
    const { figma, comps, data, buttons, variant } = setup();
    const both = {
      ...buttons,
      variants: [
        {
          ...buttons.variants[0]!,
          props: { ...buttons.variants[0]!.props, Surface: 'Light' },
          key: 'Type=Primary, Surface=Light, State=Default',
        },
        variant('Type=Primary, Surface=Dark, State=Default', 300),
      ],
    };
    await runScript(figma, 'figma/kit.js', data([both]));
    const board = comps.findAll((n) => n.name === 'Button · Component + Labels')[0]!;
    const bands = board.children.filter((c) => /^(Light|Dark) · /.test(c.name));
    expect(bands.map((b) => b.name.split(' · ')[0])).toEqual(['Light', 'Dark']);
    expect(bands[0]!.y).toBeLessThan(bands[1]!.y);
    const g = (n: N) => (n.fills[0] as { color: { g: number } }).color.g;
    expect(g(bands[0]!)).toBe(1);
    expect(g(bands[1]!)).toBeCloseTo(0x15 / 255);
  });

  it('removes a variant whose text matches its own fill and reports weak contrast', async () => {
    const { figma, comps, frame, data, buttons } = setup();
    // the Disabled layer: white text on the white fill; the Default one: black text on green (fine)
    const layer = frame.children[1]!;
    layer.fills = [solid(1, 1, 1)];
    (layer.children[0] as N).fills = [solid(1, 1, 1)];
    const out = await runScript(figma, 'figma/kit.js', data([buttons]));
    expect(out.blank).toEqual(['button: Type=Primary, State=Disabled']);
    expect(
      sets(comps)
        .find((s) => s.name === 'Button')!
        .children.map((c) => c.name),
    ).not.toContain('Type=Primary, State=Disabled');
  });

  it('finds the smallest layer that holds a box when no layer matches it exactly', async () => {
    const { figma, comps, frame, data, buttons } = setup();
    // the site wrapped the button in a layer 10% bigger than the box the page reported
    const wrap = figma.createFrame();
    wrap.x = 97;
    wrap.y = 199;
    wrap.resize(126, 42);
    wrap.fills = [GREEN];
    wrap.appendChild(label(figma, 'Wrapped'));
    frame.appendChild(wrap);
    const lost = {
      ...buttons,
      variants: [
        { ...buttons.variants[0]!, src: { frameId: frame.id, box: { x: 100, y: 200, w: 120, h: 40 } } },
      ],
    };
    frame.children[0]!.remove(); // the exact layer is gone
    const out = await runScript(figma, 'figma/kit.js', data([lost]));
    expect(out.missing).toEqual([]);
    expect(sets(comps).find((s) => s.name === 'Button')!.children).toHaveLength(1);
  });

  it('--rebuild removes the kit Sections and builds again; refuses when screens use the components', async () => {
    const { figma, comps, frame, data, buttons } = setup();
    await runScript(figma, 'figma/kit.js', data([buttons]));
    const first = comps.children.filter((c) => c.type === 'SECTION')[0]!.id;
    const out = await runScript(figma, 'figma/kit.js', data([buttons], { rebuild: true }));
    expect(out).toMatchObject({ sets: 1, variants: 3, removed: 1 });
    expect(comps.children.filter((c) => c.type === 'SECTION')).toHaveLength(1);
    expect(comps.children.some((c) => c.id === first)).toBe(false);
    // a screen uses the Default component: a rebuild is refused unless forced
    const comp = sets(comps)[0]!.children[0]!;
    frame.appendChild(comp.createInstance());
    const refused = await runScript(figma, 'figma/kit.js', data([buttons], { rebuild: true }));
    expect(refused.refused).toBe(1);
    expect(comps.findAll((n) => n.type === 'COMPONENT_SET')).toHaveLength(1);
    const forced = await runScript(figma, 'figma/kit.js', data([buttons], { rebuild: true, force: true }));
    expect(forced).toMatchObject({ variants: 3 });
  });

  it('a rerun adds only the new variant and creates no duplicates', async () => {
    const { figma, comps, data, buttons, variant } = setup();
    await runScript(figma, 'figma/kit.js', data());
    const before = sets(comps)
      .find((s) => s.name === 'Button')!
      .children.map((c) => c.id);
    const more = {
      ...buttons,
      variants: [
        ...buttons.variants,
        variant('Type=Primary, State=Focus', 200, { delta: { outline: '#0a1a14 2' } }),
      ],
    };
    const out = await runScript(figma, 'figma/kit.js', data([more]));
    expect(out).toMatchObject({ variants: 1, states: 1 });
    const set = sets(comps).filter((s) => s.name === 'Button');
    expect(set).toHaveLength(1);
    const ids = set[0]!.children.map((c) => c.id);
    for (const id of before) expect(ids).toContain(id);
    expect(ids).toHaveLength(4);
    expect(set[0]!.children.map((c) => c.name)).toContain('Type=Primary, State=Focus');
    expect(comps.children.filter((c) => c.type === 'SECTION')).toHaveLength(2);
    const focus = set[0]!.children.find((c) => c.name.endsWith('Focus'))!;
    expect((focus.effects as Array<{ spread: number }>)[0]!.spread).toBe(2);
  });

  it('lists variants whose layer is not found and builds the others', async () => {
    const { figma, comps, data, buttons, variant } = setup();
    const bad = {
      ...buttons,
      variants: [
        buttons.variants[0]!,
        variant('Type=Primary, State=Pressed', 640, { delta: { bg: '#008f5f' } }),
      ],
    };
    const out = await runScript(figma, 'figma/kit.js', data([bad]));
    expect(out.missing).toEqual(['button: Type=Primary, State=Pressed']);
    expect(sets(comps).find((s) => s.name === 'Button')!.children).toHaveLength(1);
  });
});

describe('figma/swap.js with the kit', () => {
  it('swaps the layers a variant was built from for instances, keeping their own text', async () => {
    const { figma, comps, frame, data, buttons } = setup();
    const use = (y: number, text: string) => ({ frameId: frame.id, box: box(100, y), label: text });
    const withUses = {
      ...buttons,
      variants: [
        { ...buttons.variants[0]!, uses: [use(200, 'Get a quote')] },
        buttons.variants[1]!,
        { ...buttons.variants[2]!, uses: [use(300, 'Sold out')] },
      ],
    };
    await runScript(figma, 'figma/kit.js', data([withUses]));
    const swapData = {
      mode: 'swap',
      runId: 'r',
      areaKey: 'area:a1',
      pageId: frame.parent!.id,
      componentsSection: null,
      componentsPageId: comps.id,
      frameIds: [frame.id],
      kit: [
        {
          set: 'button',
          variant: 'Type=Primary, State=Default',
          frameId: frame.id,
          box: box(100, 200),
          label: 'Get a quote',
        },
        {
          set: 'button',
          variant: 'Type=Primary, State=Disabled',
          frameId: frame.id,
          box: box(100, 300),
          label: 'Sold out',
        },
      ],
    };
    const out = await runScript(figma, 'figma/swap.js', swapData);
    expect(out).toMatchObject({ kit: 2, reverted: 0 });
    const inst = frame.children.filter((c) => c.type === 'INSTANCE');
    expect(inst).toHaveLength(2);
    expect(inst.map((i) => i.findAll((n) => n.type === 'TEXT')[0]!.characters).sort()).toEqual([
      'Get a quote',
      'Sold out',
    ]);
    expect(inst.map((i) => i.y).sort()).toEqual([200, 300]);
  });

  it('keeps the layer when its structure differs from the component', async () => {
    const { figma, comps, frame, data, buttons } = setup();
    await runScript(figma, 'figma/kit.js', data([buttons]));
    frame.children[0]!.appendChild(figma.createVector()); // the layer now has an extra icon
    const out = await runScript(figma, 'figma/swap.js', {
      mode: 'swap',
      runId: 'r',
      areaKey: 'area:a1',
      pageId: frame.parent!.id,
      componentsSection: null,
      componentsPageId: comps.id,
      frameIds: [frame.id],
      kit: [
        {
          set: 'button',
          variant: 'Type=Primary, State=Default',
          frameId: frame.id,
          box: box(100, 200),
          label: '',
        },
      ],
    });
    expect(out.kit).toBe(0);
    expect(out.skipped).toBe(1);
    expect(frame.children.some((c) => c.type === 'INSTANCE')).toBe(false);
  });
});
