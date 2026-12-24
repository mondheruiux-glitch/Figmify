import { describe, expect, it } from 'vitest';
import { demoPng } from '../../src/interactions/demo-image.js';
import { canAdvance, SENSITIVE_FIELD } from '../../src/interactions/safety.js';
import { answersFor, demoValue } from '../../src/interactions/wizard.js';

const step = {
  heading: 'h',
  groups: [
    {
      options: [
        { css: '#a', name: 'Charity' },
        { css: '#b', name: 'Yourself' },
      ],
    },
  ],
  checks: ['#terms'],
  fields: [{ css: '#mail', kind: 'email' as const, hint: 'email', option: '' }],
  files: ['#photo'],
  advance: null,
  sensitive: [],
  signIn: false,
  signature: '',
};

describe('step walker', () => {
  it('presses only advance buttons', () => {
    for (const ok of ['Continue', 'Next step', 'Get started', 'Preview']) expect(canAdvance(ok)).toBe(true);
    for (const no of ['Publish fundraiser', 'Pay now', 'Continue to payment', 'Submit', 'Delete'])
      expect(canAdvance(no)).toBe(false);
  });

  it('knows which fields never get a value', () => {
    for (const s of ['password', 'cc-number', 'Sort code', 'Account number', 'CVV'])
      expect(SENSITIVE_FIELD.test(s)).toBe(true);
    expect(SENSITIVE_FIELD.test('text sf-title Fundraiser title')).toBe(false);
  });

  it('answers what is on screen, choosing the branch asked for', () => {
    expect(answersFor(step, 1)).toEqual([
      { choose: { css: '#b' } },
      { choose: { css: '#terms' } },
      { fill: { target: { css: '#mail' }, value: 'demo@example.com' } },
      { upload: { css: '#photo' } },
    ]);
  });

  it('puts a later date field after an earlier one', () => {
    const field = { css: 'x', kind: 'date' as const, hint: '', option: '' };
    const now = new Date('2026-01-01T00:00:00Z');
    expect(demoValue(field, now, 0)).toBe('2026-01-31');
    expect(demoValue(field, now, 1)).toBe('2026-03-02');
  });

  it('makes a real PNG', () => {
    const png = demoPng(4, 2);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(4);
  });
});
