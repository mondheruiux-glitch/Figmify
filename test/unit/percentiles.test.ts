import { describe, expect, it } from 'vitest';
import { percentiles } from '../../src/cli/commands/bench.js';

describe('percentiles', () => {
  it('computes nearest-rank p50 and p95', () => {
    const vals = Array.from({ length: 20 }, (_, i) => (i + 1) * 100);
    expect(percentiles(vals, [50, 95])).toEqual({ p50: 1000, p95: 1900 });
    expect(percentiles([], [50, 95])).toEqual({});
  });
});
