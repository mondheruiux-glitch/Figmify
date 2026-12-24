import { describe, expect, it } from 'vitest';
import { redact, redactUrl } from '../../src/log.js';

describe('redact', () => {
  it('masks secret keys at any depth', () => {
    expect(
      redact({
        headers: { Authorization: 'Bearer abc', cookie: 'sid=1' },
        nested: [{ password: 'x' }],
        ok: 1,
      }),
    ).toEqual({
      headers: { Authorization: '[redacted]', cookie: '[redacted]' },
      nested: [{ password: '[redacted]' }],
      ok: 1,
    });
  });

  it('masks token-like query parameters inside strings', () => {
    expect(redactUrl('https://a.test/cb?code=123&state=xyz&page=2')).toBe(
      'https://a.test/cb?code=[redacted]&state=[redacted]&page=2',
    );
    expect(redact('see https://a.test/?access_token=zzz')).toBe(
      'see https://a.test/?access_token=[redacted]',
    );
  });
});
