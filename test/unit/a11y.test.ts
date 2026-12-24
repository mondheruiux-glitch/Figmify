import { describe, expect, it } from 'vitest';
import { auditSet, suggestColor, type A11yEntry } from '../../src/design/a11y.js';
import { contrastRatio } from '../../src/design/contrast.js';
import type { UiStyle } from '../../src/design/kit-types.js';

const style = (o: Partial<UiStyle> = {}): UiStyle => ({
  bg: '#ffffff',
  fg: '#111111',
  border: null,
  borderW: 0,
  radius: 8,
  family: 'Inter',
  weight: 400,
  size: 16,
  h: 40,
  padX: 16,
  outline: null,
  underline: false,
  opacity: 1,
  backdrop: '#ffffff',
  textColors: [o.fg ?? '#111111'],
  ...o,
});
const entry = (o: Partial<A11yEntry> = {}): A11yEntry => ({
  variant: 'Type=Primary, State=Default',
  state: 'Default',
  kind: 'button',
  group: 'g1',
  box: { w: 120, h: 40 },
  style: style(),
  ...o,
});
const rules = (xs: Array<{ rule: string }>) => xs.map((x) => x.rule);

describe('auditSet', () => {
  it('passes a clean button', () => {
    expect(auditSet('Button / Primary', [entry()])).toEqual([]);
  });

  it('flags low text contrast and suggests a passing colour', () => {
    const e = entry({ style: style({ fg: '#ffffff', bg: '#7fd1ae', textColors: ['#ffffff'] }) });
    const i = auditSet('Button / Primary', [e]).find((x) => x.rule === 'text-contrast')!;
    expect(i.need).toBe('4.5:1');
    expect(i.found).toMatch(/^\d+\.\d:1$/);
    expect(contrastRatio(i.suggest!, '#7fd1ae')).toBeGreaterThanOrEqual(4.5);
  });

  it('lets large text pass at 3:1', () => {
    // #767676 on white is 4.54, #949494 is 3.03: fails normal text, passes large text
    const small = entry({ style: style({ fg: '#949494', textColors: ['#949494'], size: 16 }) });
    const large = entry({ style: style({ fg: '#949494', textColors: ['#949494'], size: 26 }) });
    expect(rules(auditSet('A', [small]))).toContain('text-contrast');
    expect(rules(auditSet('A', [large]))).not.toContain('text-contrast');
  });

  it('flags a focus change that is only opacity, and small targets', () => {
    const issues = auditSet('Button / Primary', [
      entry({ box: { w: 20, h: 20 }, style: style({ h: 20 }) }),
      entry({ state: 'Focus', variant: 'State=Focus', delta: { opacity: 0.85 } }),
    ]);
    expect(rules(issues)).toEqual(expect.arrayContaining(['focus-visible', 'target-size']));
  });

  it('accepts an outline with enough contrast as a focus indicator', () => {
    const ok = entry({
      state: 'Focus',
      delta: { outline: '#0a1a14 2' },
      style: style({ outline: '#0a1a14 2' }),
    });
    expect(rules(auditSet('Button / Primary', [ok]))).not.toContain('focus-visible');
    const weak = entry({
      state: 'Focus',
      delta: { outline: '#eeeeee 2' },
      style: style({ outline: '#eeeeee 2' }),
    });
    expect(rules(auditSet('Button / Primary', [weak]))).toContain('focus-visible');
  });

  it('checks the boundary of a form field', () => {
    const faint = entry({ kind: 'input', style: style({ bg: null, border: '#dddddd', borderW: 1 }) });
    const i = auditSet('Input / Text', [faint]).find((x) => x.rule === 'non-text-contrast')!;
    expect(i.need).toBe('3:1');
    expect(contrastRatio(i.suggest!, '#ffffff')).toBeGreaterThanOrEqual(3);
    const solid = entry({ kind: 'input', style: style({ bg: null, border: '#555555', borderW: 1 }) });
    expect(rules(auditSet('Input / Text', [solid]))).not.toContain('non-text-contrast');
  });

  it('flags a current state that differs only in colour', () => {
    const base = entry({ kind: 'nav-item', state: 'Default', style: style({ fg: '#111111' }) });
    const cur = entry({
      kind: 'nav-item',
      state: 'Current',
      style: style({ fg: '#006644', textColors: ['#006644'] }),
    });
    expect(rules(auditSet('Navigation / Item', [base, cur]))).toContain('color-only');
    const bold = entry({
      kind: 'nav-item',
      state: 'Current',
      style: style({ fg: '#006644', textColors: ['#006644'], weight: 700 }),
    });
    expect(rules(auditSet('Navigation / Item', [base, bold]))).not.toContain('color-only');
  });

  it('flags an icon-only control that has no name', () => {
    const e = entry({ iconOnly: true, named: false, hasText: false });
    expect(rules(auditSet('Button / Icon', [e]))).toContain('no-name');
    expect(rules(auditSet('Button / Icon', [{ ...e, named: true }]))).not.toContain('no-name');
  });
});

describe('suggestColor', () => {
  it('keeps the hue and returns a hex that passes', () => {
    const c = suggestColor('#d4a017', '#ffffff', 4.5);
    expect(c).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastRatio(c, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});
