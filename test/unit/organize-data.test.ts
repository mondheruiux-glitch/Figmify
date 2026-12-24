import { describe, expect, it } from 'vitest';
import {
  areaData,
  flowsData,
  pageList,
  sitemapData,
  structureData,
  type Caps,
} from '../../src/figma/organize-data.js';
import { buildBlueprint } from '../../src/structure/blueprint.js';
import { seedRun } from './seed-run.js';

const L = { maxAttempts: 3, maxPolls: 60 };
const CAPS: Caps = {
  annotations: true,
  categories: true,
  reactions: true,
  devStatus: false,
  export: true,
  thumbnail: true,
};

function captured() {
  const s = seedRun();
  const { store, run, home, pricing, login, blogA } = s;
  [home, pricing, login, blogA].forEach((id, i) => store.setFigmaNode(run.id, `section:${id}`, `10:${i}`));
  store.setFigmaNode(run.id, 'page', '0:1');
  store.setFigmaNode(run.id, 'page:screens', '0:1');
  const jobs = store.listJobs(run.id);
  jobs.forEach((j, i) => {
    store.applyJobEvent(j.id, { type: 'assign', captureId: `cap${i}abcdef` }, L);
    store.applyJobEvent(j.id, { type: 'submitted' }, L);
    store.applyJobEvent(j.id, { type: 'completed', nodeId: `20:${i}` }, L);
  });
  const homeJob = jobs.find((j) => j.routeId === home)!;
  store.setScreenFacts(run.id, homeJob.id, {
    docW: 1440,
    docH: 3000,
    links: [
      { href: 'https://s.test/pricing', x: 100, y: 20, w: 80, h: 24, region: 'nav' },
      { href: 'https://elsewhere.test/', x: 0, y: 0, w: 10, h: 10, region: 'footer' },
    ],
    headings: [{ level: 1, text: 'Lamps' }],
    landmarks: ['main'],
    forms: [],
    fonts: [],
    colors: [],
    images: 0,
    imagesNoAlt: 0,
    buttons: 0,
    cssVars: [],
  });
  const bp = buildBlueprint(store, run.id, s.config);
  return { ...s, bp, homeJob, pricingNode: `20:${jobs.findIndex((j) => j.routeId === pricing)}` };
}

describe('organize data', () => {
  it('structure data names route Sections with code, title and template', () => {
    const { store, run, config, bp } = captured();
    const d = structureData(store, run.id, config, bp);
    expect(d.pages.map((p) => p.name)).toEqual([
      'Cover',
      'Read me',
      'Site map',
      'Flows',
      '---',
      'Screens',
      '---',
      'Archive',
    ]);
    expect(d.areas[0]!.routes[0]).toEqual({ sectionId: '10:0', code: '1.01', name: '1.01 Lamps — /' });
  });

  it('area data carries frame names, hotspots to captured frames and spec rows', () => {
    const { store, run, config, bp, pricingNode } = captured();
    const d = areaData(store, run.id, config, bp, bp.areas[0]!.id, CAPS, { Screen: 'c1' });
    expect(d.pageId).toBe('0:1');
    // Home's frame also starts the first flow, so it carries the flow's name.
    expect(d.starts).toEqual([{ nodeId: '20:0', name: 'F1 Evaluate and sign up' }]);
    const r = d.routes[0]!;
    expect(r.frames[0]!.name).toBe('1.01 Lamps / Desktop 1440 / Default');
    expect(r.frames[0]!.hotspots).toEqual([
      { x: 100, y: 20, w: 80, h: 24, to: pricingNode, label: '/pricing' },
    ]);
    expect(r.rows.find((x) => x.label === 'Leads to')).toEqual({
      label: 'Leads to',
      lines: [
        { text: '2.01 Pricing · header nav', link: { type: 'NODE', value: pricingNode } },
        { text: '4.01 A · link', link: { type: 'NODE', value: '20:3' } }, // sampled-out /blog/b folds into /blog/a
      ],
    });
    expect(r.rows.find((x) => x.label === 'Headings')).toEqual({
      label: 'Headings',
      lines: [{ text: 'H1 Lamps' }],
    });
    expect(d.features).toMatchObject({ annotations: true, hotspots: true, markReady: false });
  });

  it('per-area layout links only to frames on the same page', () => {
    const { store, run, config, bp } = captured();
    const per = { ...bp, layout: 'per-area' as const };
    store.setFigmaNode(run.id, `page:area:${per.areas[0]!.id}`, '0:9');
    const d = areaData(store, run.id, config, per, per.areas[0]!.id, CAPS, {});
    expect(d.routes[0]!.frames[0]!.hotspots).toEqual([]);
  });

  it('site map and flows data link cards to captured frames', () => {
    const { store, run, config, bp, pricingNode } = captured();
    store.setFigmaNode(run.id, 'page:sitemap', '0:2');
    store.setFigmaNode(run.id, 'page:flows', '0:3');
    const map = sitemapData(store, run.id, config, bp);
    expect(map.home).toMatchObject({ code: '1.01', link: '20:0' });
    expect(map.columns[0]!.cards[0]).toMatchObject({ code: '2.01', nav: true, link: pricingNode });
    const flows = flowsData(store, run.id, config, bp, CAPS);
    const evaluate = flows.flows.find((f) => f.name.endsWith('Evaluate and sign up'))!;
    expect(evaluate.rows[0]!.steps.map((s) => s.via)).toEqual(['start', 'header nav', 'button']);
    expect(evaluate.rows[0]!.steps[1]!.nodeId).toBe(pricingNode);
    expect(flows.thumbnails).toBe(true);
  });
});

describe('page order', () => {
  const areas = [
    { id: 'a1', name: 'Home', routes: ['r1'] },
    { id: 'a2', name: 'Shop', routes: ['r2'] },
  ];
  const full = { tokens: true, components: true, kit: true, icons: true };
  it('is Cover, Read me, Site map, Flows, Design tokens, Components, then the screens, Archive and the inbox', () => {
    expect(pageList({ layout: 'per-area', areas }, full).map((p) => p.name)).toEqual([
      'Cover',
      'Read me',
      'Site map',
      'Flows',
      'Design tokens',
      'Components',
      '---',
      '1 · Home',
      '2 · Shop',
      '---',
      'Archive',
      'Capture inbox',
    ]);
  });
  it('leaves out the design pages when their steps are off, and has no inbox on a single page', () => {
    expect(pageList({ layout: 'single', areas }).map((p) => p.name)).toEqual([
      'Cover',
      'Read me',
      'Site map',
      'Flows',
      '---',
      'Screens',
      '---',
      'Archive',
    ]);
  });
});
