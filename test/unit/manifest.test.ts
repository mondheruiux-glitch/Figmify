import { describe, expect, it } from 'vitest';
import { InteractionManifestSchema } from '../../src/interactions/manifest.js';
import example from '../../docs/examples/lmcap.interactions.json' with { type: 'json' };

describe('interaction manifest', () => {
  it('accepts the documented example', () =>
    expect(InteractionManifestSchema.parse(example).states).toHaveLength(6));
  it('rejects unknown steps, long waits and too many steps', () => {
    const bad = (steps: unknown[]) =>
      InteractionManifestSchema.safeParse({ version: 1, states: [{ route: '/', name: 'x', steps }] }).success;
    expect(bad([{ eval: 'alert(1)' }])).toBe(false);
    expect(bad([{ wait: 60_000 }])).toBe(false);
    expect(bad(Array.from({ length: 21 }, () => ({ press: 'Escape' })))).toBe(false);
  });
});
