import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kitCommand, kitSummary } from '../../src/cli/commands/kit.js';
import { recordStep } from '../../src/cli/commands/organize.js';
import { iconList } from '../../src/design/kit-state.js';
import type { UiFacts } from '../../src/design/kit-types.js';
import { seedRun } from './seed-run.js';

const L = { maxAttempts: 3, maxPolls: 60 };
const tree = (y: number) => ({
  t: 'box' as const,
  b: [10, y, 120, 40] as [number, number, number, number],
  bg: '#00c685',
  k: [
    {
      t: 'text' as const,
      b: [50, y + 10, 30, 20] as [number, number, number, number],
      s: 'Go',
      f: [15, 600, 20, 'Inter'] as [number, number, number, string],
    },
  ],
});
const style = {
  bg: '#00c685',
  fg: '#000000',
  border: null,
  borderW: 0,
  radius: 8,
  family: 'Inter',
  weight: 600,
  size: 15,
  h: 40,
  padX: 20,
  outline: null,
  underline: false,
  opacity: 1,
};
const facts = (ui: UiFacts | null) => ({
  docW: 1440,
  docH: 3000,
  links: [],
  headings: [],
  landmarks: [],
  forms: [],
  fonts: [],
  colors: [],
  images: 0,
  imagesNoAlt: 0,
  buttons: 0,
  cssVars: [],
  ui,
});

function seeded(withFacts = true) {
  const s = seedRun();
  const jobs = s.store.listJobs(s.run.id);
  jobs.forEach((j, i) => {
    s.store.applyJobEvent(j.id, { type: 'assign', captureId: `cap${i}abcdef` }, L);
    s.store.applyJobEvent(j.id, { type: 'submitted' }, L);
    s.store.applyJobEvent(j.id, { type: 'completed', nodeId: `20:${i}` }, L);
  });
  if (withFacts)
    s.store.setScreenFacts(
      s.run.id,
      jobs[0]!.id,
      facts({
        els: [
          {
            kind: 'button',
            box: { x: 10, y: 10, w: 120, h: 40 },
            label: 'Go',
            group: 'button:p',
            region: 'main',
            flags: {},
            style,
            tree: tree(10),
          },
          {
            kind: 'button',
            box: { x: 10, y: 80, w: 120, h: 40 },
            label: 'Stop',
            group: 'button:p',
            region: 'main',
            flags: { disabled: true },
            style: { ...style, opacity: 0.5 },
            tree: tree(80),
          },
        ],
        icons: [{ box: { x: 5, y: 5, w: 24, h: 24 }, name: 'Shield' }],
        states: { 'button:p': { hover: { bg: '#00a870' } } },
      }),
    );
  return { ...s, firstFrame: '20:0' };
}

describe('lmcap kit', () => {
  it('derives from the screens and counts screens captured without facts', () => {
    const { store, run, config } = seeded();
    const st = kitCommand(store, run.id, config, {});
    expect(kitSummary(st.kit, st)).toMatchObject({
      sets: 1,
      variants: 3,
      edited: false,
      missingFacts: 3,
      screens: 4,
    });
    expect(iconList(store, run.id)).toEqual([
      { frameId: '20:0', box: { x: 5, y: 5, w: 24, h: 24 }, name: 'Shield' },
    ]);
  });

  it('keeps an edited kit until --reset, and rejects bad edits', () => {
    const { store, run, config } = seeded();
    const { kit } = kitCommand(store, run.id, config, {});
    const dir = mkdtempSync(join(tmpdir(), 'kit-'));
    const file = join(dir, 'kit.json');
    const renamed = structuredClone(kit);
    renamed.sets[0]!.name = 'Action button';
    writeFileSync(file, JSON.stringify(renamed));
    const edited = kitCommand(store, run.id, config, { set: file });
    expect(edited.edited).toBe(true);
    expect(edited.kit.sets[0]!.name).toBe('Action button');
    expect(kitCommand(store, run.id, config, { reset: true }).kit.sets[0]!.name).toBe('Button');

    const bad = structuredClone(kit);
    bad.sets[0]!.variants[0]!.part.kids.push({
      p: 'image',
      name: 'Media',
      src: ['99:9', 0, 0, 10, 10], // a screen that is not in this run
      w: 10,
      h: 10,
    });
    writeFileSync(file, JSON.stringify(bad));
    expect(() => kitCommand(store, run.id, config, { set: file })).toThrow(/LMC-KIT-001/);
    writeFileSync(file, '{"version":2,"sets":[{"key":"x"}]}');
    expect(() => kitCommand(store, run.id, config, { set: file })).toThrow(/LMC-KIT-001/);
    writeFileSync(file, 'nope');
    expect(() => kitCommand(store, run.id, config, { set: file })).toThrow(/LMC-KIT-001/);
  });
});

describe('kit step results', () => {
  const result = {
    sections: { Atoms: '1:2' },
    sets: 1,
    variants: 3,
    missing: [],
    created: 3,
    updated: 0,
    removed: 0,
    kept: 0,
    placeholders: 0,
  };
  it('records a finished kit step', () => {
    const { store, run } = seeded();
    expect(() => recordStep(store, run.id, 'kit', result)).not.toThrow();
  });
  it('refuses a rebuild that screens depend on with LMC-ORG-004', () => {
    const { store, run } = seeded();
    expect(() => recordStep(store, run.id, 'kit', { ...result, refused: 4 })).toThrow(
      /LMC-ORG-004|instances/,
    );
    expect(store.listEvents(run.id, 'design.kit')).toHaveLength(0);
  });
});
