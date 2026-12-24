import { describe, expect, it } from 'vitest';
import { similarity } from '../../src/responsive/signature.js';

describe('similarity', () => {
  it('is Jaccard over sets', () => {
    expect(similarity(['a', 'b', 'c'], ['a', 'b', 'c'])).toBe(1);
    expect(similarity(['a', 'b'], ['b', 'c'])).toBeCloseTo(1 / 3);
    expect(similarity([], [])).toBe(1);
  });
});
