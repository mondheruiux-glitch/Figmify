import { describe, expect, it } from 'vitest';
import { createLimiter, sha256, shortHash, sleep } from '../../src/util.js';

describe('util', () => {
  it('hashes deterministically', () => {
    expect(sha256('a')).toBe('ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb');
    expect(shortHash('a')).toBe('ca978112ca');
    expect(shortHash('a', 6)).toBe('ca9781');
  });

  it('limits concurrency', async () => {
    const limit = createLimiter(2);
    let active = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 6 }, () =>
        limit(async () => {
          active++;
          peak = Math.max(peak, active);
          await sleep(10);
          active--;
        }),
      ),
    );
    expect(peak).toBe(2);
  });
});
