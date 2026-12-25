import { coverTemplate } from '../../src/figma/templates.js';
import { populateFrame } from './design-fixture.js';
import { installCoverTemplates, mockFigma } from './figma-mock.js';
import { seedRun } from './seed-run.js';

const L = { maxAttempts: 3, maxPolls: 60 };

/** A seeded run whose screens are frames in a mock Figma file, ready for every organize step. */
export function scene(
  extend?: (s: ReturnType<typeof seedRun>) => void,
  db?: string,
  opts: Parameters<typeof mockFigma>[0] = {},
) {
  const s = seedRun(db);
  extend?.(s);
  const { store, run } = s;
  const figma = mockFigma(opts);
  installCoverTemplates(figma, { web: coverTemplate('web'), mobile: coverTemplate('mobile') });
  const page = figma.createPage();
  page.name = 'LMCAP · s.test';
  store.setFigmaNode(run.id, 'page', page.id);
  for (const r of store.listRoutes(run.id, 'keep')) {
    const section = figma.createSection();
    page.appendChild(section);
    section.setSharedPluginData('lmcap', 'key', `section:${r.id}`);
    section.resizeWithoutConstraints(2200, 1200);
    store.setFigmaNode(run.id, `section:${r.id}`, section.id);
    for (const j of store.listJobs(run.id).filter((x) => x.routeId === r.id)) {
      const f = figma.createFrame();
      f.resize(1440, 1000);
      f.x = 680;
      f.y = 120;
      section.appendChild(f);
      store.applyJobEvent(j.id, { type: 'assign', captureId: `cap${j.id}xyz` }, L);
      store.applyJobEvent(j.id, { type: 'submitted' }, L);
      store.applyJobEvent(j.id, { type: 'completed', nodeId: f.id }, L);
    }
  }
  const homeJob = store.listJobs(run.id).find((j) => j.routeId === s.home)!;
  store.setScreenFacts(run.id, homeJob.id, {
    docW: 1440,
    docH: 1000,
    links: [{ href: 'https://s.test/pricing', x: 100, y: 20, w: 80, h: 24, region: 'nav' }],
    headings: [],
    landmarks: [],
    forms: [],
    fonts: [],
    colors: [],
    images: 0,
    imagesNoAlt: 0,
    buttons: 0,
    cssVars: [],
  });
  return { ...s, figma, page };
}

/** The same with content in the frames, UI facts on Home, and every design step switched on. */
export function kitScene(db?: string) {
  const x = scene(undefined, db, { measure: (chars, size) => chars.length * size * 0.55 });
  const config = {
    ...x.config,
    design: { ...x.config.design, tokens: true, components: true, kit: true, icons: true, swap: true },
  };
  for (const j of x.store.listJobs(x.run.id).filter((n) => n.nodeId)) {
    const frame = x.figma.all().find((n) => n.id === j.nodeId)!;
    const { button, text } = populateFrame(x.figma, frame);
    button.x = 24;
    button.y = 24;
    button.resize(120, 40);
    text.resize(23, 20);
    text.x = 48.5;
    text.y = 10;
    const vec = x.figma.createVector();
    vec.resize(16, 16);
    vec.vectorPaths = [{ data: 'M0 0L8 8' }];
    const wrap = x.figma.createFrame();
    wrap.x = 300;
    wrap.y = 24;
    wrap.resize(24, 24);
    wrap.appendChild(vec);
    frame.appendChild(wrap);
  }
  const home = x.store.listJobs(x.run.id).find((j) => j.routeId === x.home)!;
  const style = {
    bg: '#00c685',
    fg: '#ffffff',
    border: null,
    borderW: 0,
    radius: 8,
    family: 'Inter',
    weight: 600,
    size: 14,
    h: 40,
    padX: 20,
    outline: null,
    underline: false,
    opacity: 1,
  };
  x.store.setScreenFacts(x.run.id, home.id, {
    ...x.store.getScreenFacts(home.id)!,
    ui: {
      els: [
        {
          kind: 'button',
          box: { x: 24, y: 24, w: 120, h: 40 },
          label: 'Buy',
          group: 'button:p',
          region: 'main',
          flags: {},
          style,
          tree: {
            t: 'box',
            b: [24, 24, 120, 40],
            bg: '#00c685',
            r: 8,
            k: [
              {
                t: 'text',
                b: [72.5, 34, 23, 20],
                s: 'Buy',
                f: [14, 400, 20, 'Inter'],
                c: '#ffffff',
              },
            ],
          },
        },
      ],
      icons: [{ box: { x: 300, y: 24, w: 24, h: 24 }, name: 'Shield' }],
      states: { 'button:p': { hover: { bg: '#00a870' } } },
    },
  });
  x.store.setRunConfig(x.run.id, config);
  return { ...x, config, run: x.store.getRun(x.run.id) };
}
