import { describe, expect, it } from 'vitest';
import { organizeBatches, organizeSteps } from '../../src/cli/commands/organize.js';

const bp = (n: number, flows = 1) => ({
  areas: Array.from({ length: n }, (_, i) => ({ id: `a${i + 1}` })) as never,
  flows: Array.from({ length: flows }, () => ({})) as never,
});
const design = { tokens: true, kit: true, icons: true, components: true, swap: false };

describe('organizeBatches', () => {
  it('groups the steps that can run as parallel use_figma calls', () => {
    const steps = organizeSteps(bp(3), design);
    expect(organizeBatches(steps, 'per-area')).toEqual([
      ['structure'],
      ['profile:a1', 'profile:a2', 'profile:a3'],
      ['tokens'],
      ['bind:a1'],
      ['bind:a2'],
      ['bind:a3'],
      ['kit'],
      ['icons'],
      ['components'],
      ['foundations'],
      ['area:a1', 'area:a2', 'area:a3'],
      ['sitemap'],
      ['flows'],
      ['cover'],
    ]);
  });
  it('runs area steps one at a time when they share the Screens page', () => {
    const batches = organizeBatches(organizeSteps(bp(2), {}), 'single');
    expect(batches).toEqual([['structure'], ['area:a1'], ['area:a2'], ['sitemap'], ['flows'], ['cover']]);
  });
  it('keeps every step exactly once and in order', () => {
    const steps = organizeSteps(bp(4, 0), design);
    expect(organizeBatches(steps).flat()).toEqual(steps);
  });
});
