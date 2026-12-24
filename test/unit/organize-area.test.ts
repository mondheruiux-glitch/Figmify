import { describe, expect, it } from 'vitest';
import { mockFigma, runScript } from './figma-mock.js';

function scene() {
  const figma = mockFigma();
  const page = figma.createPage();
  const section = figma.createSection();
  page.appendChild(section);
  section.resizeWithoutConstraints(2400, 1400);
  const home = figma.createFrame();
  home.resize(1440, 3000);
  home.x = 680;
  home.y = 120;
  section.appendChild(home);
  const section2 = figma.createSection();
  page.appendChild(section2);
  const pricing = figma.createFrame();
  pricing.resize(1440, 2000);
  section2.appendChild(pricing);
  return { figma, page, section, home, pricing };
}
type Scene = ReturnType<typeof scene>;

const data = (s: Scene, over: Record<string, unknown> = {}) => ({
  mode: 'area',
  runId: 'run_1',
  areaKey: 'area:a1',
  pageId: s.page.id,
  specWidth: 360,
  pad: 120,
  gap: 200,
  features: { specCards: true, annotations: true, hotspots: true, starts: true, markReady: false },
  categories: {
    Screen: 'cat1',
    Interaction: 'cat2',
    Responsive: 'cat3',
    Accessibility: 'cat4',
    'Dev note': 'cat5',
  },
  starts: [{ nodeId: s.home.id, name: '1.01 Home · Desktop 1440' }],
  routes: [
    {
      sectionId: s.section.id,
      code: '1.01',
      title: 'Home',
      status: 'Captured · as built',
      rows: [
        {
          label: 'URL',
          lines: [{ text: 'https://s.test/', link: { type: 'URL', value: 'https://s.test/' } }],
        },
        { label: 'Colors', swatches: ['#111111'] },
      ],
      frames: [
        {
          nodeId: s.home.id,
          name: '1.01 Home / Desktop 1440 / Default',
          annotations: [{ category: 'Screen', md: '**1.01 Home** · Desktop 1440' }],
          hotspots: [{ x: 100, y: 20, w: 80, h: 24, to: s.pricing.id, label: '/pricing' }],
        },
      ],
    },
  ],
  ...over,
});

describe('area.js', () => {
  it('names frames, adds a spec card, annotations, hotspots and starting points', async () => {
    const s = scene();
    const out = await runScript(s.figma, 'figma/area.js', data(s));
    expect(out).toEqual({ named: 1, cards: 1, annotations: 1, hotspots: 1, starts: 1, ready: 0 });
    expect(s.home.name).toBe('1.01 Home / Desktop 1440 / Default');
    const card = s.section.children.find((c) => c.name === 'Spec · 1.01')!;
    expect([card.x, card.y]).toEqual([120, 120]);
    const url = card.findAll((n) => n.type === 'TEXT' && n.characters === 'https://s.test/')[0]!;
    expect(url.hyperlinks).toEqual([{ start: 0, end: 15, link: { type: 'URL', value: 'https://s.test/' } }]);
    expect(s.home.annotations).toEqual([
      { labelMarkdown: '**1.01 Home** · Desktop 1440', categoryId: 'cat1' },
    ]);
    const hs = s.home.children.find((c) => c.name === 'hotspot → /pricing')!;
    expect([hs.x, hs.y, hs.width, hs.height]).toEqual([100, 20, 80, 24]);
    expect(hs.reactions[0]).toMatchObject({
      trigger: { type: 'ON_CLICK' },
      actions: [{ type: 'NODE', destinationId: s.pricing.id, navigation: 'NAVIGATE' }],
    });
    expect(s.page.flowStartingPoints).toEqual([{ nodeId: s.home.id, name: '1.01 Home · Desktop 1440' }]);
    expect(s.section.width).toBe(680 + 1440 + 120);
  });

  it('rebuilds its own nodes on rerun and keeps the designer’s annotations and starting points', async () => {
    const s = scene();
    s.page.flowStartingPoints = [{ nodeId: '99:1', name: 'Designer flow' }];
    s.home.annotations = [{ labelMarkdown: 'Designer note' }];
    await runScript(s.figma, 'figma/area.js', data(s));
    await runScript(s.figma, 'figma/area.js', data(s));
    expect(s.section.children.filter((c) => c.name.startsWith('Spec ·'))).toHaveLength(1);
    expect(s.home.children.filter((c) => c.name.startsWith('hotspot'))).toHaveLength(1);
    expect(s.home.annotations).toEqual([
      { labelMarkdown: 'Designer note' },
      { labelMarkdown: '**1.01 Home** · Desktop 1440', categoryId: 'cat1' },
    ]);
    expect(s.page.flowStartingPoints).toEqual([
      { nodeId: '99:1', name: 'Designer flow' },
      { nodeId: s.home.id, name: '1.01 Home · Desktop 1440' },
    ]);
  });

  it('keeps other areas’ starting points on a shared page', async () => {
    const s = scene();
    await runScript(s.figma, 'figma/area.js', data(s));
    await runScript(
      s.figma,
      'figma/area.js',
      data(s, { areaKey: 'area:a2', routes: [], starts: [{ nodeId: s.pricing.id, name: '2.01' }] }),
    );
    await runScript(s.figma, 'figma/area.js', data(s));
    expect(s.page.flowStartingPoints.map((p) => p.nodeId)).toEqual([s.pricing.id, s.home.id]);
  });

  it('skips features that are off or unavailable', async () => {
    const s = scene();
    const out = await runScript(
      s.figma,
      'figma/area.js',
      data(s, {
        features: { specCards: false, annotations: false, hotspots: false, starts: false, markReady: true },
      }),
    );
    expect(out).toEqual({ named: 1, cards: 0, annotations: 0, hotspots: 0, starts: 0, ready: 0 });
    expect(s.home.annotations).toEqual([]);
  });
});
