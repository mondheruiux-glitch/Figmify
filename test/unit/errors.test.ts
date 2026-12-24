import { describe, expect, it } from 'vitest';
import { AppError, ERROR_CODES, isAppError, toAppError } from '../../src/errors.js';

describe('AppError', () => {
  it('carries code, catalog message, detail and retryable flag', () => {
    const e = new AppError('LMC-NAV-001', 'after 30000 ms', true);
    expect(e.code).toBe('LMC-NAV-001');
    expect(e.message).toBe(`LMC-NAV-001: ${ERROR_CODES['LMC-NAV-001']} after 30000 ms`);
    expect(e.retryable).toBe(true);
    expect(isAppError(e)).toBe(true);
  });

  it('wraps unknown errors with a fallback code', () => {
    const e = toAppError(new Error('boom'), 'LMC-CAP-002');
    expect(e.code).toBe('LMC-CAP-002');
    expect(e.message).toContain('boom');
  });

  it('every code matches the LMC-AREA-NNN pattern', () => {
    for (const code of Object.keys(ERROR_CODES)) expect(code).toMatch(/^LMC-[A-Z]{3,4}-\d{3}$/);
  });
});
