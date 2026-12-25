import { describe, expect, it } from 'vitest';
import { cssNameOf, toCss, toDtcg, weightOf } from '../../src/design/export.js';
import { TokenSetSchema } from '../../src/design/types.js';

const set = TokenSetSchema.parse({
  version: 1,
  colors: [
    { name: 'color/brand', hex: '#00c685', n: 4, css: '--color-brand' },
    { name: 'text/primary', hex: '#ffffff', n: 9 },
    { name: 'text', hex: '#000000', n: 2 }, // a token and a group with the same name
  ],
  semantic: [{ name: 'action/primary/default', ref: 'color/brand', use: 'fill', n: 3 }],
  text: [
    {
      name: 'heading/h1',
      family: 'Inter',
      style: 'Semi Bold',
      size: 48,
      lh: 56,
      ls: -1,
      n: 3,
      installed: true,
    },
    { name: 'body/md', family: 'Inter', style: 'Regular', size: 14, lh: null, ls: 0, n: 9, installed: true },
  ],
  space: [{ name: 'space/8', v: 8, n: 3 }],
  radius: [
    { name: 'radius/sm', v: 4, n: 2 },
    { name: 'radius/full', v: 9999, n: 2 },
  ],
  shadows: [{ name: 'shadow/sm', x: 0, y: 4, blur: 12, spread: 0, hex: '#000000', alpha: 0.1, n: 2 }],
});

describe('design export', () => {
  it('writes W3C design tokens, nested by name', () => {
    expect(toDtcg(set)).toEqual({
      color: {
        brand: { $type: 'color', $value: '#00c685' },
        text: {
          primary: { $type: 'color', $value: '#ffffff' },
          $root: { $type: 'color', $value: '#000000' },
        },
      },
      semantic: { action: { primary: { default: { $type: 'color', $value: '{color.brand}' } } } },
      typography: {
        heading: {
          h1: {
            $type: 'typography',
            $value: {
              fontFamily: 'Inter',
              fontWeight: 600,
              fontSize: '48px',
              lineHeight: '56px',
              letterSpacing: '-1px',
            },
          },
        },
        body: {
          md: {
            $type: 'typography',
            $value: { fontFamily: 'Inter', fontWeight: 400, fontSize: '14px', letterSpacing: '0px' },
          },
        },
      },
      space: { '8': { $type: 'dimension', $value: '8px' } },
      radius: { sm: { $type: 'dimension', $value: '4px' }, full: { $type: 'dimension', $value: '9999px' } },
      shadow: {
        sm: {
          $type: 'shadow',
          $value: {
            color: 'rgba(0, 0, 0, 0.1)',
            offsetX: '0px',
            offsetY: '4px',
            blur: '12px',
            spread: '0px',
          },
        },
      },
    });
  });
  it('writes CSS custom properties, keeping the site names', () => {
    const css = toCss(set);
    expect(css).toContain('--color-brand: #00c685;');
    expect(css).toContain('--color-text-primary: #ffffff;');
    expect(css).toContain('--color-action-primary-default: var(--color-brand);');
    expect(css).toContain('--space-8: 8px;');
    expect(css).toContain('--radius-full: 9999px;');
    expect(css).toContain('--shadow-sm: 0px 4px 12px 0px rgba(0, 0, 0, 0.1);');
    expect(css).toContain('--text-heading-h1-weight: 600;');
    expect(css).toContain('--text-heading-h1-line-height: 56px;');
    expect(css).not.toContain('--text-body-md-line-height');
    expect(css.startsWith(':root {')).toBe(true);
  });
  it('writes a shadow of two layers as one token', () => {
    const [s] = set.shadows;
    const two = {
      ...set,
      shadows: [{ ...s!, more: [{ x: 0, y: 1, blur: 2, spread: 0, hex: '#000000', alpha: 0.2 }] }],
    };
    expect(toCss(two)).toContain('rgba(0, 0, 0, 0.1), 0px 1px 2px 0px rgba(0, 0, 0, 0.2);');
    expect((toDtcg(two).shadow as { sm: { $value: unknown[] } }).sm.$value).toHaveLength(2);
  });
  it('maps font styles to weights and names', () => {
    expect(['Regular', 'Medium', 'Semi Bold', 'Bold', 'Extra Bold', 'Light', 'Black'].map(weightOf)).toEqual([
      400, 500, 600, 700, 800, 300, 900,
    ]);
    expect(cssNameOf('space', { name: 'space/12_5' })).toBe('--space-12-5');
  });
});
