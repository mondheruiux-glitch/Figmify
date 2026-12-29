import { describe, expect, it } from 'vitest';
import { mayClick } from '../../src/discover/crawler.js';

describe('how long the click search goes on', () => {
  const o = { maxTotal: 2000, steadyMs: 240_000, timeBudgetMs: 900_000 };
  const at = (min: number, barren: number, made = 300) => mayClick({ made, barren, ms: min * 60_000 }, o);

  it('clicks for the steady time whether or not it finds something', () => {
    expect(at(3, 299)).toBe(true);
  });
  it('goes on after that only while it still finds screens, and never past the end', () => {
    expect(at(10, 5)).toBe(true);
    expect(at(10, 80)).toBe(false);
    expect(at(16, 0)).toBe(false);
  });
  it('stops at the most clicks a run may make', () => {
    expect(at(1, 0, 2000)).toBe(false);
  });
});
