import { describe, expect, it } from 'vitest';
import { applyPreset, buildRunConfig } from '../../src/config/load.js';
import { parseFigmaFileUrl } from '../../src/config/figma-url.js';
import { ReadySchema } from '../../src/config/schema.js';
import { readyOptionsFor } from '../../src/capture/ready.js';
import { parseViewports } from '../../src/config/viewports.js';

const FIG = 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Site?node-id=12-34&t=x';

describe('parseViewports', () => {
  it('expands presets in the given order', () => {
    expect(parseViewports('desktop,mobile').map((v) => [v.id, v.width, v.height, v.isMobile])).toEqual([
      ['desktop', 1440, 900, false],
      ['mobile', 390, 844, true],
    ]);
  });

  it('parses custom sizes with DPR and mobile flag', () => {
    const [v] = parseViewports('1280x800@2:mobile');
    expect(v).toMatchObject({
      id: '1280x800',
      width: 1280,
      height: 800,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
  });

  it('rejects junk and duplicates', () => {
    expect(() => parseViewports('desktop,huge')).toThrow(/LMC-CFG-002/);
    expect(() => parseViewports('desktop,desktop')).toThrow(/LMC-CFG-002/);
  });
});

describe('parseFigmaFileUrl', () => {
  it('reads key and node id', () => {
    expect(parseFigmaFileUrl(FIG)).toEqual({ fileKey: 'AbCdEfGhIjKlMnOpQrStUv', nodeId: '12:34' });
  });
  it('uses the branch key for branch links', () => {
    expect(
      parseFigmaFileUrl('https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/branch/ZzYyXxWwVvUuTtSsRrQqPp/Site')
        .fileKey,
    ).toBe('ZzYyXxWwVvUuTtSsRrQqPp');
  });
  it('refuses FigJam, Slides and other hosts', () => {
    expect(() => parseFigmaFileUrl('https://figma.com/board/AbCdEfGhIjKlMnOpQrStUv/x')).toThrow(
      /LMC-FIG-001/,
    );
    expect(() => parseFigmaFileUrl('https://evil.test/design/AbCdEfGhIjKlMnOpQrStUv/x')).toThrow(
      /LMC-FIG-001/,
    );
  });
});

describe('buildRunConfig', () => {
  it('requires --authorized', () => {
    expect(() => buildRunConfig({ url: 'https://a.test', figma: FIG })).toThrow(/LMC-CFG-003/);
  });

  it('fills defaults and lets flags win over the file config', () => {
    const c = buildRunConfig(
      { url: 'https://a.test/', figma: FIG, authorized: true, maxPages: '5', exclude: ['/admin/**'] },
      { discovery: { maxPages: 99, maxDepth: 1 }, maskSelectors: ['.email'] },
    );
    expect(c.discovery.maxPages).toBe(5);
    expect(c.discovery.maxDepth).toBe(1);
    expect(c.scope.exclude).toEqual(['/admin/**']);
    expect(c.maskSelectors).toEqual(['.email']);
    expect(c.viewports.map((v) => v.id)).toEqual(['desktop', 'tablet', 'mobile']);
    expect(c.ready.maxTotalMs).toBe(15000);
    expect(c.figma.fileKey).toBe('AbCdEfGhIjKlMnOpQrStUv');
  });

  it('has completeness defaults', () => {
    expect(ReadySchema.parse({})).toMatchObject({
      placeholderMinPx: 200,
      placeholderMaxMs: 6000,
      contentQuietMs: 2000,
      captureRecheckMs: 3000,
      forceIntersecting: true,
      revealHidden: true,
    });
  });

  it('applies matching routeOverrides in order', () => {
    const c = buildRunConfig(
      { url: 'https://a.test', figma: FIG, authorized: true },
      {
        routeOverrides: {
          '/hero*': { freeze: false, maxPageHeight: 4000, ready: { networkMaxMs: 1000 } },
          '/**': { maxPageHeight: 8000 },
        },
      },
    );
    const ro = readyOptionsFor(c, 'https://a.test/hero-page');
    expect(ro.freeze).toBe(false);
    expect(ro.maxPageHeight).toBe(4000);
    expect(ro.networkMaxMs).toBe(1000);
  });

  it('handoff preset turns on interaction states', () => {
    expect(applyPreset({}, 'handoff')).toEqual({
      discovery: { maxPages: 150, maxDepth: 5, clickProbe: { enabled: true } },
      interactions: { auto: true, maxStatesPerRoute: 8 },
      design: { tokens: true, components: true, kit: true, icons: true, swap: true },
    });
    expect(applyPreset({ interactions: { auto: false }, design: { tokens: false } }, 'handoff')).toEqual({
      discovery: { maxPages: 150, maxDepth: 5, clickProbe: { enabled: true } },
      interactions: { auto: false, maxStatesPerRoute: 8 },
      design: { tokens: false, components: true, kit: true, icons: true, swap: true },
    });
    expect(applyPreset({ a: 1 })).toEqual({ a: 1 });
    expect(() => applyPreset({}, 'x')).toThrow(/LMC-CFG-001/);
  });

  it('design extras are off by default', () => {
    const c = buildRunConfig({ url: 'https://a.test', figma: FIG, authorized: true });
    expect(c.design).toMatchObject({ tokens: false, components: false, swap: false, minRepeats: 3 });
    expect(c.design).toMatchObject({
      kit: false,
      icons: false,
      maxKitSets: 40,
      kitStates: ['hover', 'focus', 'pressed'],
    });
  });

  it('hidden-screen discovery: mining and soft-404 are on, the click probe only with the preset, and a user can turn it off', () => {
    const base = { url: 'https://s.test/', figma: FIG, authorized: true };
    const plain = buildRunConfig(base);
    expect(plain.discovery.mineRoutes).toBe(true);
    expect(plain.discovery.soft404).toBe(true);
    expect(plain.discovery.clickProbe).toEqual({
      enabled: false,
      workers: 4,
      maxPerPage: 40,
      maxTotal: 2000,
      steadyMs: 240_000,
      timeBudgetMs: 900_000,
    });
    expect(buildRunConfig(base, applyPreset({}, 'handoff')).discovery.clickProbe.enabled).toBe(true);
    const off = applyPreset({ discovery: { clickProbe: { enabled: false } } }, 'handoff');
    expect(buildRunConfig(base, off).discovery.clickProbe.enabled).toBe(false);
  });
});
