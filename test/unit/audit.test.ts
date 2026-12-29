import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setCaseStudy } from '../../src/cli/commands/case-study.js';
import { buildReport } from '../../src/cli/commands/report.js';
import { auditData, auditSteps } from '../../src/figma/audit.js';
import { advance, auditOf, startPass, unfinishedSteps } from '../../src/relay/driver.js';
import { loadBlueprint } from '../../src/structure/blueprint.js';
import { sampleCaseStudy } from './case-study-sample.js';
import { endOf, follow } from './fake-claude.js';
import { runScript } from './figma-mock.js';
import { kitScene } from './organize-scene.js';

let home = '';
const saved = process.env.LMCAP_HOME;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'lmcap-audit-'));
  process.env.LMCAP_HOME = home;
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  if (saved === undefined) delete process.env.LMCAP_HOME;
  else process.env.LMCAP_HOME = saved;
});

/** A file organized from start to end, and helpers to check it again after changing it. */
async function finished() {
  const x = kitScene(join(home, 'lmcap.db'));
  const r = { store: x.store, run: x.run, config: x.config };
  const go = async (breakIt?: (code: string) => string | null) => {
    const n = advance(r);
    return follow(x.figma, x.run.fileKey, 'calls' in n ? n.calls : [], breakIt);
  };
  const seen = await go();
  const page = (name: string) => x.figma.root.children.find((p) => p.name === name)!;
  const again = async () => {
    startPass(r, { audit: true });
    await go();
    return auditOf(r)!;
  };
  const found = async (id: string) => (await again()).checks.find((c) => c.id === id)!;
  return { ...x, r, go, seen, page, again, found };
}

describe('the audit of the finished file', () => {
  it('runs at the end of organizing, changes nothing, and finds nothing missing', async () => {
    const f = await finished();
    expect(f.seen.slice(-2).map((s) => s.out.step)).toEqual(['audit:file', 'audit:screens:0']);
    const a = auditOf(f.r)!;
    expect(endOf(f.seen)).toMatchObject({
      finished: true,
      audit: { passed: a.passed, of: a.of, problems: a.of - a.passed },
    });
    expect(a.checks.filter((c) => c.level === 'broken' && !c.ok)).toEqual([]);
    const shape = () => JSON.stringify(f.figma.all().map((n) => [n.id, n.name, n.x, n.y, n.children.length]));
    const before = shape();
    const keys = f.figma.root.getSharedPluginDataKeys('lmcap').length;
    expect(await f.again()).toEqual(a);
    expect(shape()).toBe(before);
    expect(f.figma.root.getSharedPluginDataKeys('lmcap')).toHaveLength(keys);
  });

  it('checks the case study page too, but not an earlier one the user changed', async () => {
    const f = await finished();
    const idOf = (path: string) =>
      f.store
        .listJobs(f.run.id)
        .find((j) => !j.stateKey && new URL(f.store.getRoute(j.routeId).canonical).pathname === path)!.id;
    const content = sampleCaseStudy(idOf);
    setCaseStudy(f.store, f.run, f.config, content);
    startPass(f.r);
    expect(endOf(await f.go())).toMatchObject({ finished: true });
    const dead = () => auditOf(f.r)!.checks.find((c) => c.id === 'links.dead')!;
    expect(auditOf(f.r)!.checks.filter((c) => c.level === 'broken' && !c.ok)).toEqual([]);

    const mine = f.page('Case study').children[0]!;
    const link = mine.findOne((n) => n.type === 'TEXT' && (n.hyperlink as any)?.type === 'NODE')!;
    link.characters = 'My own words';
    link.setRangeHyperlink(0, link.characters.length, { type: 'NODE', value: '9:999' });
    await f.again();
    expect(dead()).toMatchObject({ ok: false, found: 1 });

    setCaseStudy(f.store, f.run, f.config, { ...content, title: 'Making a lamp shop easier to compare' });
    startPass(f.r);
    await f.go();
    expect(f.page('Case study').children).toHaveLength(2);
    expect(dead()).toMatchObject({ ok: true });
  });

  it('finds what is broken: an empty page, a deleted page and screen, a blank screen, dead links', async () => {
    const f = await finished();
    const jobs = f.store.listJobs(f.run.id);
    const node = (id: string) => f.figma.all().find((n) => n.id === id)!;
    for (const c of [...f.page('Read me').children]) c.remove();
    f.page('Design tokens').remove();
    node(jobs[1]!.nodeId!).remove();
    for (const c of [...node(jobs[2]!.nodeId!).children]) c.remove();
    const a = await f.again();
    const of = (id: string) => a.checks.find((c) => c.id === id)!;
    expect(of('pages.empty')).toMatchObject({ found: 1, ok: false, at: [f.page('Read me').id] });
    expect(of('pages.missing').found).toBe(1);
    expect(of('screens.missing').found).toBe(1);
    expect(of('screens.blank')).toMatchObject({ found: 1, at: [jobs[2]!.nodeId] });
    expect(of('links.dead').found).toBeGreaterThan(0); // the Site map and flows still link the deleted screen
    expect(a.ok).toBe(false);
    expect(a.checks[0]!.level).toBe('broken');
  });

  it('finds a page the Site map does not show and a flow that was not drawn', async () => {
    const f = await finished();
    f.page('Site map')
      .findOne((n) => n.hyperlinks.length > 0)!
      .remove();
    f.page('Flows').children[0]!.remove();
    expect((await f.found('map.missing')).found).toBe(1);
    expect((await f.found('flows.missing')).found).toBe(1);
  });

  it('measures components: names, Auto Layout, variants, contrast, tokens', async () => {
    const f = await finished();
    const set = f.page('Components').findOne((n) => n.type === 'COMPONENT_SET')!;
    const value = async (id: string) => (await f.found(id)).found;
    const was = {
      names: await value('components.names'),
      layout: await value('components.layout'),
      variants: await value('components.variants'),
      contrast: await value('components.contrast'),
      colors: await value('components.colors'),
    };
    const comp = set.children[0]!;
    const text = f.figma.createText();
    text.name = 'div';
    text.characters = 'Buy';
    text.fontSize = 14;
    text.fontName = { family: 'Inter', style: 'Regular' };
    text.fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 } }];
    const box = f.figma.createFrame();
    box.name = 'Frame 12';
    box.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
    box.appendChild(text);
    comp.appendChild(box);
    expect(await value('components.names')).toBe(was.names + 2);
    expect(await value('components.contrast')).toBe(was.contrast + 1);
    expect(await value('components.layout')).toBeLessThan(was.layout);
    expect(await value('components.colors')).toBeLessThan(was.colors);
    set.appendChild(comp.copyTree());
    expect(await value('components.variants')).toBeGreaterThan(was.variants);
  });

  it('counts layers that cover each other in part, not a card on its background', async () => {
    const f = await finished();
    const was = (await f.found('overlaps')).found;
    const add = (x: number, w: number) => {
      const c = f.figma.createFrame();
      c.x = x;
      c.y = 90_000;
      c.resize(w, 100);
      f.page('Flows').appendChild(c);
      return c;
    };
    add(0, 500);
    add(10, 100); // on top of the first
    expect((await f.found('overlaps')).found).toBe(was);
    const late = add(450, 100); // sticks out
    expect(await f.found('overlaps')).toMatchObject({ found: was + 1 });
    late.remove();
  });

  it('is out of date after screens were added, and keeps what an earlier pass left undone', async () => {
    const f = await finished();
    startPass(f.r, { all: true });
    await f.go((code) => (/^\/\/ lmcap:[^:]+:sitemap#/.test(code) ? 'broke' : null));
    await f.again();
    expect(unfinishedSteps(f.r)).toEqual([{ step: 'sitemap', code: 'LMC-ORG-006' }]);
    f.store.event(f.run.id, 'figma.arranged', {});
    expect(auditOf(f.r)).toBeNull();
    expect(buildReport(f.store, f.r.run, f.config).audit).toBeNull();
  });

  it('the report says what is wrong in words, with links to the layers', async () => {
    const f = await finished();
    for (const c of [...f.page('Flows').children]) c.remove();
    await f.again();
    const { audit } = buildReport(f.store, f.r.run, f.config);
    expect(audit).toMatchObject({ ok: false });
    expect(audit!.problems[0]).toEqual({
      level: 'broken',
      problem: '1 empty pages (at most 0)',
      look: [expect.stringMatching(/node-id=\d+-\d+$/)],
    });
  });

  it('reads large captures in groups of 40 screens, each only once', async () => {
    const f = await finished();
    const { store, run, config } = f;
    const bp = loadBlueprint(store, run.id, config);
    for (let i = 0; i < 90; i++) {
      const id = store.upsertRoute(run.id, {
        canonical: `https://s.test/x/${i}`,
        fetchUrl: `https://s.test/x/${i}`,
        depth: 1,
        source: 'link',
        template: `/x/${i}`,
        ord: 100 + i,
      }).id;
      bp.areas[0]!.routes.push(id);
      store.ensureJob(run.id, id, 'desktop', '', 0);
      const j = store.listJobs(run.id).find((n) => n.routeId === id)!;
      const L = { maxAttempts: 3, maxPolls: 60 };
      store.applyJobEvent(j.id, { type: 'assign', captureId: `cap${j.id}xyz` }, L);
      store.applyJobEvent(j.id, { type: 'submitted' }, L);
      store.applyJobEvent(j.id, { type: 'completed', nodeId: `9:${i}` }, L);
    }
    const steps = auditSteps(store, run.id);
    expect(steps).toEqual(['audit:file', 'audit:screens:0', 'audit:screens:40', 'audit:screens:80']);
    const ids = steps.slice(1).flatMap((s) => {
      const d = auditData(store, run.id, config, bp, s);
      return d.scope === 'screens' ? d.frames.map((x) => x.id) : [];
    });
    expect(ids).toHaveLength(94);
    expect(new Set(ids).size).toBe(94);
    const last = auditData(store, run.id, config, bp, 'audit:screens:80');
    expect(await runScript(f.figma, 'figma/audit.js', last)).toMatchObject({ missing: 14, screens: 0 });
  });
});
