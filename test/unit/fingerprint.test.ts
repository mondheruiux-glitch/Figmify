import { describe, expect, it } from 'vitest';
import { hamming, simhash64, structureHash } from '../../src/discover/fingerprint.js';

const page = (sections: number) => [
  '>body',
  '>body>header',
  '>body>header>nav',
  ...Array.from({ length: sections }, (_, i) => `>body>main>section${i % 3 ? '' : '>div'}`),
  '>body>footer',
];

describe('fingerprints', () => {
  it('equal structure gives equal hashes', () => {
    expect(simhash64(page(5))).toBe(simhash64(page(5)));
    expect(structureHash(page(5))).toBe(structureHash(page(5)));
  });
  it('small changes stay close, different pages stay far', () => {
    const a = simhash64(page(20));
    expect(hamming(a, simhash64(page(21)))).toBeLessThanOrEqual(8);
    expect(
      hamming(a, simhash64(['>body', '>body>form', '>body>form>input', '>body>table>tr>td'])),
    ).toBeGreaterThan(10);
  });
});
