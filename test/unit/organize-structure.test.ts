import { describe, expect, it } from 'vitest';
import { CATEGORIES } from '../../src/figma/organize-data.js';
import { mockFigma, runScript, type MockFigma, type N } from './figma-mock.js';

const routeSection = (figma: MockFigma, page: N, key: string) => {
  const s = figma.createSection();
  page.appendChild(s);
  s.setSharedPluginData('lmcap', 'key', key);
  s.resizeWithoutConstraints(2000, 1200);
  const f = figma.createFrame();
  f.resize(1440, 900);
  s.appendChild(f);
  return s;
};

function setup() {
  const figma = mockFigma();
  const runPage = figma.createPage();
  runPage.name = 'LMCAP · s.test';
  runPage.setSharedPluginData('lmcap', 'run', 'run_1');
  const a = routeSection(figma, runPage, 'section:r_a');
  const b = routeSection(figma, runPage, 'section:r_b');
  const stale = figma.createFrame();
  stale.name = '[replaced] Pricing · Desktop 1440';
  b.appendChild(stale);
  const userPage = figma.createPage();
  userPage.name = 'My notes';
  return { figma, runPage, a, b, userPage };
}

const TOP = [
  { key: 'cover', name: 'Cover' },
  { key: 'readme', name: 'Read me' },
  { key: 'sitemap', name: 'Site map' },
  { key: 'flows', name: 'Flows' },
  { key: 'sep1', name: '---' },
];
const data = (layout: 'single' | 'per-area', ids: { runPage: string; a: string; b: string }) => ({
  mode: 'structure',
  runId: 'run_1',
  layout,
  runPageId: ids.runPage,
  gap: 200,
  pad: 120,
  categories: CATEGORIES,
  pages:
    layout === 'single'
      ? [
          ...TOP,
          { key: 'screens', name: 'Screens' },
          { key: 'sep2', name: '---' },
          { key: 'archive', name: 'Archive' },
        ]
      : [
          ...TOP,
          { key: 'area:a1', name: '1 · Home' },
          { key: 'area:a2', name: '2 · Plans' },
          { key: 'sep2', name: '---' },
          { key: 'archive', name: 'Archive' },
          { key: 'inbox', name: 'Capture inbox' },
        ],
  areas: [
    {
      key: 'area:a1',
      name: '1 Home',
      page: layout === 'single' ? 'screens' : 'area:a1',
      routes: [{ sectionId: ids.a, name: '1.01 Home — /', code: '1.01' }],
    },
    {
      key: 'area:a2',
      name: '2 Plans',
      page: layout === 'single' ? 'screens' : 'area:a2',
      routes: [{ sectionId: ids.b, name: '2.01 Pricing — /pricing', code: '2.01' }],
    },
  ],
});

describe('structure.js', () => {
  it('single layout: pages in order, run page becomes Screens with nested area Sections', async () => {
    const { figma, runPage, a, b, userPage } = setup();
    const out = await runScript(
      figma,
      'figma/structure.js',
      data('single', { runPage: runPage.id, a: a.id, b: b.id }),
    );
    expect(figma.root.children.map((p) => p.name)).toEqual([
      'Cover',
      'Read me',
      'Site map',
      'Flows',
      '---',
      'Screens',
      '---',
      'Archive',
      'My notes',
    ]);
    expect(out.pages.screens).toBe(runPage.id);
    const area1 = runPage.children.find((c) => c.name === '1 Home')!;
    expect(area1.type).toBe('SECTION');
    expect(a.parent).toBe(area1);
    expect(a.name).toBe('1.01 Home — /');
    expect([a.x, a.y]).toEqual([120, 120]);
    expect(out.archived).toBe(1);
    const archive = figma.root.children.find((p) => p.name === 'Archive')!;
    expect(archive.children.map((n) => n.name)).toEqual(['[replaced] 2.01 Pricing · Desktop 1440']);
    expect(userPage.parent).toBe(figma.root);
    expect(out.caps).toEqual({
      annotations: true,
      categories: true,
      reactions: true,
      export: true,
      thumbnail: true,
      devStatus: false,
    });
    expect(Object.keys(out.categories)).toEqual([
      'Screen',
      'Interaction',
      'Responsive',
      'Accessibility',
      'Dev note',
    ]);
  });

  it('per-area layout: one page per area, the run page becomes the inbox', async () => {
    const { figma, runPage, a, b } = setup();
    const out = await runScript(
      figma,
      'figma/structure.js',
      data('per-area', { runPage: runPage.id, a: a.id, b: b.id }),
    );
    expect(out.pages.inbox).toBe(runPage.id);
    expect(runPage.name).toBe('Capture inbox');
    expect(a.parent!.id).toBe(out.pages['area:a1']);
    expect(out.containers['area:a2']).toBe(out.pages['area:a2']);
    expect(figma.root.children.at(-2)!.name).toBe('Capture inbox');
  });

  it('is idempotent and leaves no probe nodes behind', async () => {
    const { figma, runPage, a, b } = setup();
    const d = data('single', { runPage: runPage.id, a: a.id, b: b.id });
    const first = await runScript(figma, 'figma/structure.js', d);
    const second = await runScript(figma, 'figma/structure.js', d);
    expect(second.pages).toEqual(first.pages);
    expect(second.containers).toEqual(first.containers);
    expect(second.categories).toEqual(first.categories);
    expect(second.moved).toBe(0);
    expect(figma.root.children).toHaveLength(9);
    expect(figma.all().some((n) => n.name.startsWith('lmcap probe'))).toBe(false);
  });

  it('reports devStatus and missing annotations honestly', async () => {
    const figma = mockFigma({ devStatus: true, annotations: false });
    const runPage = figma.createPage();
    const out = await runScript(figma, 'figma/structure.js', {
      ...data('single', { runPage: runPage.id, a: 'x', b: 'y' }),
      areas: [],
    });
    expect(out.caps.devStatus).toBe(true);
    expect(out.caps.categories).toBe(false);
    expect(out.categories).toEqual({});
  });
});
