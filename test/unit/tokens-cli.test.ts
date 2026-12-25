import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tokensCommand, tokensSummary } from '../../src/cli/commands/tokens.js';
import { currentTokens } from '../../src/design/state.js';
import { recordStep, organizeSteps } from '../../src/cli/commands/organize.js';
import { setDesign } from '../../src/cli/commands/design.js';
import { RunConfigSchema } from '../../src/config/schema.js';
import { seedRun } from './seed-run.js';
import { ProfileSchema } from '../../src/design/types.js';

const profile = ProfileSchema.parse({
  frames: 1,
  nodes: 5,
  colors: [
    { hex: '#ffffff', n: 9, text: 4, fill: 5, stroke: 0, control: 1 },
    { hex: '#00c685', n: 4, text: 0, fill: 4, stroke: 0, control: 3 },
  ],
  type: [{ family: 'Inter', style: 'Regular', size: 14, lh: 20, ls: 0, n: 5, role: 'body', installed: true }],
  space: [{ v: 8, n: 4 }],
  radius: [{ v: 12, n: 2 }],
  shadows: [],
});

describe('lmcap tokens', () => {
  it('needs profiles first, then derives, and shows counts', () => {
    const { store, run, config } = seedRun();
    expect(() => currentTokens(store, run.id, config)).toThrow(/LMC-ORG-001/);
    expect(recordStep(store, run.id, 'profile:a1', profile)).toEqual({ frames: 1 });
    const { set, source } = tokensCommand(store, run.id, config, {});
    expect(tokensSummary(set, source)).toMatchObject({
      source: 'auto',
      colors: 2,
      text: 1,
      space: 1,
      radius: 2, // none and the measured one
    });
  });
  it('keeps an edited set, rejects bad ones, and re-derives only when it is automatic', () => {
    const { store, run, config } = seedRun();
    recordStep(store, run.id, 'profile:a1', profile);
    const { set } = tokensCommand(store, run.id, config, {});
    const dir = mkdtempSync(join(tmpdir(), 'tok-'));
    const file = join(dir, 'tokens.json');
    const renamed = structuredClone(set);
    renamed.semantic[0]!.name = 'text/ink';
    writeFileSync(file, JSON.stringify(renamed));
    expect(tokensCommand(store, run.id, config, { set: file }).source).toBe('edited');
    expect(currentTokens(store, run.id, config).set.semantic[0]!.name).toBe('text/ink');
    recordStep(store, run.id, 'profile:a1', profile); // a newer profile does not overwrite an edit
    expect(currentTokens(store, run.id, config).set.semantic[0]!.name).toBe('text/ink');
    expect(currentTokens(store, run.id, config, true).source).toBe('auto'); // --reset

    const dup = structuredClone(set);
    dup.colors[1]!.name = dup.colors[0]!.name;
    writeFileSync(file, JSON.stringify(dup));
    expect(() => tokensCommand(store, run.id, config, { set: file })).toThrow(/LMC-TOK-001/);
    writeFileSync(file, 'not json');
    expect(() => tokensCommand(store, run.id, config, { set: file })).toThrow(/LMC-TOK-001/);
  });
});

describe('organize steps with design on', () => {
  const bp = { areas: [{ id: 'a1' }, { id: 'a2' }], flows: [] } as never;
  it('orders profile, tokens, bind, components before the area steps; without the kit there is nothing to swap', () => {
    expect(organizeSteps(bp, { tokens: true, components: true, swap: true })).toEqual([
      'structure',
      'profile:a1',
      'profile:a2',
      'tokens',
      'bind:a1',
      'bind:a2',
      'components',
      'foundations',
      'area:a1',
      'area:a2',
      'sitemap',
      'flows',
      'cover',
    ]);
    expect(organizeSteps(bp, { components: true })).toEqual([
      'structure',
      'components',
      'foundations',
      'area:a1',
      'area:a2',
      'sitemap',
      'flows',
      'cover',
    ]);
  });
});

describe('organize steps with the kit and icons on', () => {
  const bp = { areas: [{ id: 'a1' }], flows: [] } as never;
  it('builds icons before the kit that uses them, then connects the screens; the kit replaces the patterns', () => {
    expect(organizeSteps(bp, { tokens: true, kit: true, icons: true, components: true, swap: true })).toEqual(
      [
        'structure',
        'profile:a1',
        'tokens',
        'bind:a1',
        'icons',
        'kit',
        'swap:a1',
        'foundations',
        'area:a1',
        'sitemap',
        'flows',
        'cover',
      ],
    );
    expect(organizeSteps(bp, { icons: true })).toEqual([
      'structure',
      'icons',
      'foundations',
      'area:a1',
      'sitemap',
      'flows',
      'cover',
    ]);
  });
  it('records a kit result and rejects a malformed one', () => {
    const { store, run } = seedRun();
    expect(
      recordStep(store, run.id, 'kit', {
        sections: { Atoms: '1:2' },
        sets: 2,
        variants: 5,
        missing: [],
        created: 5,
        updated: 0,
        removed: 0,
        kept: 0,
        placeholders: 0,
      }),
    ).toMatchObject({ sets: 2, variants: 5, created: 5 });
    expect(store.listEvents(run.id, 'design.kit')).toHaveLength(1);
    expect(
      recordStep(store, run.id, 'icons', {
        sectionId: '1:3',
        icons: 9,
        created: 9,
        named: 2,
        occurrences: 30,
      }),
    ).toMatchObject({ icons: 9 });
    expect(() => recordStep(store, run.id, 'kit', { sets: 1 })).toThrow(/LMC-ORG-001/);
  });
});

describe('lmcap design', () => {
  it('turns the design steps on for an existing run and rejects other values', () => {
    const { store, run, config } = seedRun();
    expect(setDesign(store, run.id, config, { tokens: 'true', components: 'true' })).toMatchObject({
      tokens: true,
      components: true,
      swap: false,
    });
    expect(RunConfigSchema.parse(store.getRun(run.id).config).design.tokens).toBe(true);
    expect(() => setDesign(store, run.id, config, { swap: 'yes' })).toThrow(/LMC-CFG-001/);
    expect(setDesign(store, run.id, config, { kit: 'true', icons: 'true' })).toMatchObject({
      kit: true,
      icons: true,
    });
  });
});
