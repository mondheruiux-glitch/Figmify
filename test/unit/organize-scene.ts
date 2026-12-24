import { componentPieces } from '../../src/figma/design-data.js';
import { coverTemplate } from '../../src/figma/templates.js';
import { installCoverTemplates, installPieces, mockFigma } from './figma-mock.js';
import { seedRun } from './seed-run.js';

const L = { maxAttempts: 3, maxPolls: 60 };

/** A seeded run whose screens are frames in a mock Figma file, ready for every organize step. */
export function scene(extend?: (s: ReturnType<typeof seedRun>) => void) {
  const s = seedRun();
  extend?.(s);
  const { store, run } = s;
  const figma = mockFigma();
  installPieces(figma, componentPieces());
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
