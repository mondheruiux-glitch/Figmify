import { describe, expect, it } from 'vitest';
import { contrastRatio, luminance, paletteOf, pickSurface } from '../../src/design/contrast.js';

const pal = { light: '#ffffff', dark: '#061510' };

describe('contrast', () => {
  it('computes WCAG ratios', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 0);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 1);
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#ffffff')).toBeCloseTo(1, 3);
  });

  it('puts light text that sat on a dark header on the dark surface', () => {
    const c = pickSurface({ bg: null, backdrop: '#061510', textColors: ['#ffffff'] }, pal);
    expect(c.surface).toBe('Dark');
    expect(c.readable).toBe(true);
  });

  it('keeps dark text on the light surface', () => {
    expect(pickSurface({ bg: null, backdrop: '#ffffff', textColors: ['#101828'] }, pal).surface).toBe(
      'Light',
    );
  });

  it('keeps a filled green button on the light surface and judges its text against its own background', () => {
    const c = pickSurface({ bg: '#00c685', backdrop: '#ffffff', textColors: ['#ffffff'] }, pal);
    expect(c.surface).toBe('Light');
    expect(c.ratio).toBeLessThan(3); // white on this green is weak: the kit reports it instead of hiding it
    expect(c.readable).toBe(false);
  });

  it('moves a near-white filled button to the dark surface so its edge is visible', () => {
    expect(pickSurface({ bg: '#f8f8f8', textColors: ['#101828'] }, pal).surface).toBe('Dark');
  });

  it('shows a dark filled button on the light surface so its edge is visible', () => {
    expect(pickSurface({ bg: '#061510', textColors: ['#ffffff'] }, pal).surface).toBe('Light');
  });

  it('treats a picture behind light text as a dark surface', () => {
    expect(pickSurface({ bg: null, backdrop: 'image', textColors: ['#ffffff'] }, pal).surface).toBe('Dark');
    expect(pickSurface({ bg: null, backdrop: 'image', textColors: ['#101828'] }, pal).surface).toBe('Light');
  });

  it('flags white text that cannot be read on either surface of a mid grey palette', () => {
    const c = pickSurface({ bg: null, textColors: ['#808080'] }, { light: '#999999', dark: '#777777' });
    expect(c.readable).toBe(false);
  });

  it('takes the lightest and darkest colours as the palette', () => {
    expect(paletteOf(['#00c685', '#ffffff', '#061510', '#99a1af'])).toEqual({
      light: '#ffffff',
      dark: '#061510',
    });
    expect(paletteOf([])).toEqual({ light: '#ffffff', dark: '#000000' });
  });
});
