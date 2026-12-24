import { describe, expect, it } from 'vitest';
import {
  bandOf,
  dedupeCandidates,
  extractWidthThresholds,
  mediaConditionsFromCss,
} from '../../src/responsive/breakpoints.js';
import { parseViewports } from '../../src/config/viewports.js';

describe('extractWidthThresholds', () => {
  it.each([
    [['(min-width: 768px)'], [768]],
    [['(max-width: 767px)'], [768]],
    [['(max-width: 767.98px)'], [768]],
    [['screen and (min-width: 48em)'], [768]],
    [['(width >= 1024px)'], [1024]],
    [['(width < 1024px)'], [1024]],
    [['(width <= 1023px)'], [1024]],
    [['(768px <= width < 1280px)'], [768, 1280]],
    [['print', '(orientation: landscape)', '(prefers-reduced-motion: reduce)'], []],
    [
      ['(min-width: 640px)', '(min-width:640px)', '(max-width: 1279px)'],
      [640, 1280],
    ],
  ])('%j -> %j', (conds, expected) => expect(extractWidthThresholds(conds)).toEqual(expected));
});

describe('mediaConditionsFromCss', () => {
  it('reads @media preludes from raw CSS (cross-origin sheets)', () => {
    expect(
      mediaConditionsFromCss('a{}@media (min-width:768px){b{}}@media screen and (max-width: 1023px) { c{} }'),
    ).toEqual(['(min-width:768px)', 'screen and (max-width: 1023px)']);
  });
});

describe('dedupeCandidates', () => {
  const vps = parseViewports('desktop,1280x800,1024x768,tablet,mobile');
  it('pairs sizes in the same band and device class, keeping the larger and never dropping protected sizes', () => {
    expect(dedupeCandidates(vps, [768], ['desktop', 'mobile'])).toEqual([
      { keep: 'desktop', drop: '1280x800' },
      { keep: 'desktop', drop: '1024x768' },
    ]);
    expect(dedupeCandidates(vps, [900], ['desktop', 'mobile'])).toEqual([
      { keep: 'desktop', drop: '1280x800' },
      { keep: 'desktop', drop: '1024x768' },
      { keep: 'mobile', drop: 'tablet' },
    ]);
  });
  it('splits bands at thresholds', () => {
    expect(bandOf(1023, [768, 1024])).toBe(1);
    expect(bandOf(1024, [768, 1024])).toBe(2);
    expect(dedupeCandidates(vps, [1100], ['desktop', 'mobile'])).toEqual([
      { keep: 'desktop', drop: '1280x800' },
      { keep: 'mobile', drop: 'tablet' },
    ]);
  });
});
