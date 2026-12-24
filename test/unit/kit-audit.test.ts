import { describe, expect, it } from 'vitest';
import { runScript } from './figma-mock.js';
import { run } from './kit-fixtures.js';

const doc = {
  name: 'Button / Primary',
  purpose: 'p',
  anatomy: 'a',
  properties: 'p',
  states: 's',
  behavior: 'b',
  usage: 'u',
  accessibility: 'x',
  dev: 'd',
};

async function built() {
  const r = run(true, doc, {}, '02 · Buttons & Actions');
  await r.out;
  return r;
}
const audit = (figma: ReturnType<typeof run>['figma'], pageId: string, extra = {}) =>
  runScript(figma, 'figma/kit-audit.js', { pageId, expectDocs: true, fid: [], ...extra }) as Promise<
    Record<string, unknown> & { fidelity: { checked: number; off: Array<{ field: string }> } }
  >;

describe('figma/kit-audit.js', () => {
  it('passes a clean page and changes nothing', async () => {
    const { figma, comps } = await built();
    const before = comps.findAll(() => true).length;
    const r = await audit(figma, comps.id);
    expect(r).toMatchObject({
      sets: 1,
      defaultNames: 0,
      duplicates: 0,
      overlaps: 0,
      missingDocs: 0,
      clipped: 0,
    });
    expect(comps.findAll(() => true).length).toBe(before);
  });

  it('catches a default layer name, an overlap and a missing doc card', async () => {
    const { figma, comps } = await built();
    comps.findOne((n) => n.type === 'COMPONENT_SET')!.findOne((n) => n.name === 'Label')!.name = 'Frame 12';
    const card = comps.findOne((n) => n.name === 'doc card')!;
    const board = comps.findOne((n) => n.name.endsWith('Component + Labels'))!;
    card.x = board.x;
    card.y = board.y;
    const r = await audit(figma, comps.id);
    expect(r.defaultNames).toBe(1);
    expect(r.overlaps).toBeGreaterThan(0);
    card.findOne((n) => n.type === 'TEXT' && n.name === 'Name')!.characters = 'Something else';
    expect((await audit(figma, comps.id)).missingDocs).toBe(1);
  });

  it("compares height, radius, fill and font size with the site's style", async () => {
    const { figma, comps } = await built();
    const ok = await audit(figma, comps.id, {
      fid: [{ set: 'Button / Primary', h: 40, radius: 0, size: 15, bg: '#00c685' }],
    });
    expect(ok.fidelity.checked).toBe(1);
    expect(ok.fidelity.off).toEqual([]);
    const bad = await audit(figma, comps.id, {
      fid: [{ set: 'Button / Primary', h: 48, radius: 12, size: 18, bg: '#ff0000' }],
    });
    expect(bad.fidelity.off.map((o) => o.field).sort()).toEqual(['fill', 'font size', 'height', 'radius']);
  });
});
