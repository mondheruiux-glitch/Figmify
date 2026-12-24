import { describe, expect, it } from 'vitest';
import { LEVELS, lightenOptionsFor, nextLevel } from '../../src/capture/lighten.js';
import { buildRunConfig } from '../../src/config/load.js';

describe('lighten levels', () => {
  it('escalates the level on size failures only', () => {
    expect(nextLevel(0, { code: 'LMC-CAP-006', message: '' })).toBe(1);
    expect(
      nextLevel(1, { code: 'LMC-CAP-002', message: 'timed out waiting for the upload (21107153 bytes)' }),
    ).toBe(2);
    expect(nextLevel(LEVELS.length - 1, { code: 'LMC-CAP-006', message: '' })).toBe(LEVELS.length - 1);
    expect(nextLevel(0, { code: 'LMC-NAV-001', message: '' })).toBe(0);
    expect(
      nextLevel(0, { code: 'LMC-CAP-002', message: 'timed out waiting for the upload (2000000 bytes)' }),
    ).toBe(0);
    expect(nextLevel(0, { code: 'LMC-CAP-003', message: '' })).toBe(1);
  });

  it('gets harder at each level', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      expect(LEVELS[i]!.minNodes).toBeLessThan(LEVELS[i - 1]!.minNodes);
      expect(LEVELS[i]!.maxSide).toBeLessThan(LEVELS[i - 1]!.maxSide);
    }
  });

  it('reads options from config and route overrides', () => {
    const c = buildRunConfig(
      {
        url: 'https://example.com/',
        figma: 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x',
        authorized: true,
      },
      { routeOverrides: { '/art/**': { lighten: { flatten: false } } } },
    );
    expect(lightenOptionsFor(c, 'https://example.com/')).toEqual({
      enabled: true,
      flatten: true,
      images: true,
    });
    expect(lightenOptionsFor(c, 'https://example.com/art/a')).toEqual({
      enabled: true,
      flatten: false,
      images: true,
    });
  });
});
