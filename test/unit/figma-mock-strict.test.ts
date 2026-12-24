import { describe, expect, it } from 'vitest';
import { N, mockFigma } from './figma-mock.js';

// Real Figma throws on a read of a property that does not exist; green tests must not hide that.
describe('strict Figma mock', () => {
  it('throws on a property that no node has (the `node.error` bug)', () => {
    const n = new N('FRAME', 10, 10);
    expect(() => n.error).toThrow(/no such property 'error' on FRAME node/);
  });
  it('allows Plugin API names, set or not, and awaiting a node', async () => {
    const n = new N('FRAME', 10, 10);
    expect(n.layoutMode).toBeUndefined();
    expect(n.cornerRadius).toBeUndefined();
    expect(await Promise.resolve(n)).toBe(n);
    expect('error' in n).toBe(false);
  });
  it('throws on an unknown member of the figma global', () => {
    const figma = mockFigma({});
    expect(() => (figma as unknown as Record<string, unknown>).inventedApi).toThrow(/figma global object/);
  });
  it('throws for loadAllPagesAsync, which use_figma does not support', async () => {
    const figma = mockFigma({});
    await expect(figma.loadAllPagesAsync()).rejects.toThrow(/not implemented/);
  });
});
