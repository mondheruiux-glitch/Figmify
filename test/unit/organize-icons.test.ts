import { describe, expect, it } from 'vitest';
import { mockFigma, runScript, type MockFigma, type N } from './figma-mock.js';

function icon(figma: MockFigma, x: number, y: number, path: string, size = 24) {
  const wrap = figma.createFrame();
  wrap.name = 'svg';
  wrap.x = x;
  wrap.y = y;
  wrap.resize(size, size);
  const v = figma.createVector();
  v.resize(size - 4, size - 4);
  v.vectorPaths = [{ data: path }];
  v.fills = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }];
  wrap.appendChild(v);
  return wrap;
}
function setup() {
  const figma = mockFigma();
  const screens = figma.createPage();
  const comps = figma.createPage();
  const frames: N[] = [];
  for (let i = 0; i < 2; i++) {
    const f = figma.createFrame();
    f.resize(1440, 900);
    screens.appendChild(f);
    f.appendChild(icon(figma, 20, 20, 'M0 0L10 10')); // shield, 1 per screen + 1 more below
    f.appendChild(icon(figma, 20, 80, 'M0 0L10 10'));
    f.appendChild(icon(figma, 60, 20, 'M5 5L9 9', 16)); // arrow
    frames.push(f);
  }
  // not icons: has text; only plain rectangles
  const withText = figma.createFrame();
  withText.x = 200;
  withText.y = 200;
  withText.resize(40, 40);
  const t = figma.createText();
  t.characters = 'A';
  withText.appendChild(t);
  frames[0]!.appendChild(withText);
  const plain = figma.createFrame();
  plain.x = 300;
  plain.y = 300;
  plain.resize(40, 40);
  plain.appendChild(figma.createRectangle());
  frames[0]!.appendChild(plain);
  const data = (extra = {}) => ({
    mode: 'icons',
    runId: 'r',
    pageId: comps.id,
    frameIds: frames.map((f) => f.id),
    names: [{ frameId: frames[0]!.id, box: { x: 20, y: 20, w: 24, h: 24 }, name: 'Shield' }],
    maxIcons: 120,
    ...extra,
  });
  return { figma, comps, frames, data };
}

describe('figma/icons.js', () => {
  it('turns each distinct vector icon into a component, named from the page when it gave a name', async () => {
    const { figma, comps, frames, data } = setup();
    const out = await runScript(figma, 'figma/icons.js', data());
    expect(out).toMatchObject({ icons: 2, created: 2, named: 1, occurrences: 6 });
    const main = comps.findAll((n) => n.type === 'COMPONENT');
    expect(main.map((c) => c.name).sort()).toEqual(['Icon / Icon 16x16', 'Icon / Shield']);
    expect(main.find((c) => c.name === 'Icon / Shield')!.description).toBe('Used 4 times on 2 screens');
    expect(frames[0]!.children).toHaveLength(5); // the screens are untouched
    const vec = main[0]!.findAll((n) => n.type === 'VECTOR')[0]!;
    expect((vec.vectorPaths as Array<{ data: string }>)[0]!.data).toMatch(/^M/); // the SVG path is kept
  });

  it('a rerun creates no duplicates and names an icon once the page gives a name', async () => {
    const { figma, comps, data } = setup();
    await runScript(figma, 'figma/icons.js', data({ names: [] }));
    expect(comps.findAll((n) => n.type === 'COMPONENT').map((c) => c.name)).toContain('Icon / Icon 24x24');
    const again = await runScript(figma, 'figma/icons.js', data());
    expect(again).toMatchObject({ icons: 2, created: 0 });
    const main = comps.findAll((n) => n.type === 'COMPONENT');
    expect(main).toHaveLength(2);
    expect(main.map((c) => c.name).sort()).toEqual(['Icon / Icon 16x16', 'Icon / Shield']);
    expect(comps.children.filter((c) => c.type === 'SECTION')).toHaveLength(1);
  });

  it('says so when a page has no icons', async () => {
    const figma = mockFigma();
    const comps = figma.createPage();
    const f = figma.createFrame();
    figma.createPage().appendChild(f);
    const out = await runScript(figma, 'figma/icons.js', {
      mode: 'icons',
      runId: 'r',
      pageId: comps.id,
      frameIds: [f.id],
      names: [],
      maxIcons: 120,
    });
    expect(out.icons).toBe(0);
    expect(comps.findAll((n) => n.type === 'TEXT')[0]!.characters).toContain('No icons found');
  });
});
