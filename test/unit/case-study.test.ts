import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { caseStudyFacts, setCaseStudy } from '../../src/cli/commands/case-study.js';
import { organizeSteps, recordStep, stepData } from '../../src/cli/commands/organize.js';
import { review, CaseStudySchema } from '../../src/case-study/content.js';
import { caseStudyOf, saveCaseStudy } from '../../src/case-study/state.js';
import { contrastRatio } from '../../src/design/contrast.js';
import { noteFor, onColor, paletteFor } from '../../src/figma/data/case-study.js';
import { loadBlueprint } from '../../src/structure/blueprint.js';
import { sampleCaseStudy } from './case-study-sample.js';
import { runScript, type N } from './figma-mock.js';
import { kitScene } from './organize-scene.js';

type Scene = ReturnType<typeof kitScene>;
const idOf = (x: Scene) => (path: string) =>
  x.store
    .listJobs(x.run.id)
    .find((j) => !j.stateKey && new URL(x.store.getRoute(j.routeId).canonical).pathname === path)!.id;
const sample = (x: Scene) => sampleCaseStudy(idOf(x));
const save = (x: Scene, input: unknown) => setCaseStudy(x.store, x.run, x.config, input);

async function run(x: Scene, only?: string[]) {
  const steps = organizeSteps(loadBlueprint(x.store, x.run.id, x.config), {
    ...x.config.design,
    caseStudy: caseStudyOf(x.store, x.run.id) !== null,
  });
  const out: Record<string, Record<string, number>> = {};
  for (const step of only ?? steps) {
    const { file, data } = stepData(x.store, x.run.id, x.config, step);
    out[step] = recordStep(x.store, x.run.id, step, await runScript(x.figma, file, data));
  }
  return out;
}
const pageOf = (x: Scene) => x.figma.root.children.find((p) => p.name === 'Case study');
const textsOf = (n: N) => n.findAll((t) => t.type === 'TEXT').map((t) => t.characters);

describe('case study content', () => {
  const x = kitScene();

  it('accepts a complete one and says what is still open', () => {
    const r = review(CaseStudySchema.parse(sample(x)));
    expect(r).toMatchObject({
      sections: 17,
      leftOut: [],
      needed: ['next.launch'],
      pictures: ['decisions.0.old'],
    });
    expect(r.words).toBeGreaterThan(300);
  });

  it('the example Claude is given is valid, and has every section there is', () => {
    const doc = readFileSync('skills/lmcap/reference/case-study.md', 'utf8');
    const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(doc)![1]!) as Record<string, unknown>;
    const known = Object.keys(CaseStudySchema.shape).filter((k) => k !== 'look');
    expect(Object.keys(example).sort()).toEqual(known.sort());
    const ids = JSON.parse(
      JSON.stringify(example).replaceAll('"j_…"', JSON.stringify(idOf(x)('/'))),
    ) as Record<string, unknown>;
    expect(() => save(x, ids)).not.toThrow();
  });

  it('a short one is fine: what the user did not say is left out, not made up', () => {
    const { version, context, title, lead, facts } = sample(x);
    const r = review(CaseStudySchema.parse({ version, context, title, lead, facts }));
    expect(r.sections).toBe(0);
    expect(r.leftOut).toContain('Key decisions');
  });

  it.each([
    ['a decision without a cost', (c: any) => (c.decisions[0].tradeoff = 'None.'), /decisions\.0\.tradeoff/],
    ['a decision without what it was before', (c: any) => delete c.decisions[0].before, /decisions\.0/],
    ['a persona that does not say what it is based on', (c: any) => delete c.users[0].basedOn, /basedOn/],
    ['a status that does not say what is not real', (c: any) => delete c.facts.notReal, /notReal/],
    ['a study without its publisher', (c: any) => delete c.research.figures[0].publisher, /publisher/],
    ['results that do not say how they were measured', (c: any) => delete c.results.measured, /measured/],
    ['a screen of another run', (c: any) => (c.screens[0].screen = 'j_other'), /screens\.0\.screen/],
    ['a flow that does not exist', (c: any) => (c.flow.flow = 'f99'), /flow/],
    ['a link that is not a web address', (c: any) => (c.prototype = 'javascript:alert(1)'), /prototype/],
    ['a misspelled section', (c: any) => (c.resuts = {}), /resuts/],
  ])('refuses %s', (_, change, why) => {
    const c = structuredClone(sample(x));
    change(c);
    expect(() => save(x, c)).toThrow(why);
    expect(() => save(x, c)).toThrow('LMC-CAS-001');
  });
});

describe('case study colours', () => {
  it('text is readable on any brand colour, and on the band made from it', () => {
    for (const hex of [
      '#ffc800',
      '#0055ff',
      '#767676',
      '#777777',
      '#ff0000',
      '#00c685',
      '#ffffff',
      '#000000',
    ]) {
      expect(contrastRatio(hex, onColor(hex))).toBeGreaterThanOrEqual(4.5);
      for (const dark of [true, false]) {
        const p = paletteFor(hex, dark);
        expect(contrastRatio(noteFor(p.onDeep), p.deep)).toBeGreaterThanOrEqual(4.5);
        for (const bg of [p.bg, p.card, p.band])
          expect(contrastRatio(noteFor(p.muted), bg), `needed on ${bg}`).toBeGreaterThanOrEqual(4.5);
        for (const bg of [p.bg, p.card, p.band])
          for (const fg of [p.ink, p.muted])
            expect(contrastRatio(fg, bg), `${hex} ${fg} ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('case study page', () => {
  it('is only made when the user wants it', async () => {
    const x = kitScene();
    const first = await run(x);
    expect(first).not.toHaveProperty('casestudy');
    expect(pageOf(x)).toBeUndefined();

    save(x, sample(x));
    const second = await run(x);
    expect(second.casestudy).toMatchObject({ kept: 0, sections: expect.any(Number) });
    expect(x.figma.root.children.map((p) => p.name).slice(0, 4)).toEqual([
      'Cover',
      'Read me',
      'Case study',
      'Site map',
    ]);
    const readme = x.figma.root.children.find((p) => p.name === 'Read me')!;
    expect(textsOf(readme).some((t) => t.startsWith('Case study: '))).toBe(true);
  });

  it('follows the order of the blueprint and holds the words, the site’s own facts and links that work', async () => {
    const x = kitScene();
    save(x, sample(x));
    const done = await run(x);
    const root = pageOf(x)!.children[0]!;
    expect(root.children.map((s) => s.name)).toEqual([
      'Hero',
      'Project facts',
      'In 60 seconds',
      'Sections',
      'Project overview',
      'The problem',
      'Goals and constraints',
      'Process and timeline',
      'Research',
      'Competitive review',
      'Users',
      'User journey',
      'Information architecture',
      'User flow',
      'Ideation',
      'Key decisions',
      'I dropped the lamp quiz',
      'Final screens',
      'States and edge cases',
      'Style guide',
      'Accessibility',
      'Results',
      'Next steps',
      'Key takeaways',
      'Closing',
      'Sources and credits',
    ]);
    const all = textsOf(root);
    expect(all).toContain('Making a lamp shop easier to choose from');
    expect(all).toContain(
      'So the job changed from “make it look modern” to “make every price easy to find”.',
    );
    // Honest by itself: a concept, personas that nobody was interviewed for, and simulated parts are named.
    expect(all.some((t) => t.includes('the company did not order or approve it'))).toBe(true);
    expect(all.some((t) => t.includes('assumptions, not interviewed people'))).toBe(true);
    // From the run, not from the user.
    expect(all.some((t) => /^Final screens captured from s\.test on \d{4}-/.test(t))).toBe(true);
    expect(all.some((t) => /^Text on .*: \d+\.\d:1/.test(t))).toBe(true);
    const ids = new Set(x.figma.all().map((n) => n.id));
    const links = root.findAll((n) => n.type === 'TEXT' && !!n.hyperlink).map((n) => n.hyperlink as any);
    expect(links.length).toBeGreaterThan(10);
    for (const l of links) expect(l.type === 'URL' ? /^https:/.test(l.value) : ids.has(l.value)).toBe(true);
    expect(done.casestudy!.pictures).toBeGreaterThan(2);
    expect(done.casestudy!.firstDecision).toBeGreaterThan(0);
    expect(done.casestudy!.firstDecision).toBeLessThan(100);
  });

  it('nothing is wider than the page, and every layer has a name', async () => {
    const x = kitScene();
    save(x, sample(x));
    await run(x);
    const root = pageOf(x)!.children[0]!;
    const at = (n: N) => n.absoluteBoundingBox as { x: number; width: number };
    for (const n of root.findAll()) {
      if (n.type !== 'TEXT') expect(n.name).not.toMatch(/^$|^Frame|^undefined/);
      if (n.parent?.layoutWrap === 'WRAP' || n.parent?.parent?.layoutWrap === 'WRAP') continue; // the mock does not wrap
      expect(at(n).x + at(n).width, `${n.name || n.characters}`).toBeLessThanOrEqual(1441);
    }
  });

  it('a rerun replaces the page, but a page edited by hand stays beside the new one', async () => {
    const x = kitScene();
    save(x, sample(x));
    await run(x);
    expect((await run(x, ['casestudy'])).casestudy).toMatchObject({ kept: 0 });
    expect(pageOf(x)!.children).toHaveLength(1);

    const mine = pageOf(x)!.children[0]!;
    const slot = mine.findOne((n) => n.name === 'Your picture')!;
    slot.fills = [{ type: 'IMAGE', imageHash: 'old-screen', scaleMode: 'FILL' }];
    expect((await run(x, ['casestudy'])).casestudy).toMatchObject({ kept: 1 });
    expect(pageOf(x)!.children.map((c) => c.name)).toEqual(['Case study · your edits', 'Case study']);
    expect(mine.x).toBeGreaterThanOrEqual(1440);
    await run(x, ['casestudy']);
    expect(pageOf(x)!.children).toHaveLength(2);
  });

  it('without tokens, on a dark page, with typed steps, it is still drawn', async () => {
    const x = kitScene();
    x.config.design = {
      ...x.config.design,
      tokens: false,
      kit: false,
      components: false,
      icons: false,
      swap: false,
    };
    const c = {
      ...sample(x),
      platform: 'tv-app',
      flow: {
        task: 'Find a lamp.',
        steps: [
          { text: 'Open' },
          { text: 'Is it in stock?', kind: 'question' },
          { text: 'Save it', kind: 'optional' },
        ],
      },
    };
    save(x, c);
    await run(x);
    const all = textsOf(pageOf(x)!);
    expect(all).toContain('2 · Question');
    expect(all).toContain('Pattern review');
  });

  it('a short one still shows what lmcap measured, and says the status once', async () => {
    const x = kitScene();
    const { version, context, title, lead, facts } = sample(x);
    save(x, {
      ...{ version, context, title, lead },
      facts: { ...facts, status: 'Live. Nothing is simulated.', notReal: 'Nothing is simulated.' },
    });
    await run(x);
    expect(pageOf(x)!.children[0]!.children.map((s) => s.name)).toContain('Style guide');
    const status = textsOf(pageOf(x)!).find((t) => t.startsWith('Live.'))!;
    expect(status.match(/Nothing is simulated/g)).toHaveLength(1);
  });

  it('is gone from the steps once the user takes it away', () => {
    const x = kitScene();
    save(x, sample(x));
    saveCaseStudy(x.store, x.run.id, null);
    expect(caseStudyOf(x.store, x.run.id)).toBeNull();
  });
});

describe('what the run already knows', () => {
  it('lists screens by id, flows and areas in short lines', async () => {
    const x = kitScene();
    await run(x);
    const f = caseStudyFacts(x.store, x.run, x.config);
    expect(f.site).toBe('s.test');
    expect(f.screens.map((s) => s.screen)).toContain(idOf(x)('/pricing'));
    expect(f.flows.length).toBeGreaterThan(0);
    for (const s of f.screens) expect(s.is.length).toBeLessThanOrEqual(120);
  });
});
