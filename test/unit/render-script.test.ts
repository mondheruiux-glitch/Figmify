import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderScript } from '../../src/figma/organizer.js';
import { scriptPart, splitCount } from '../../src/figma/split.js';

describe('renderScript', () => {
  const data = { runId: 'r', list: Array.from({ length: 4000 }, (_, i) => `item-${i}`) };

  it('minifies the engine, keeps `const DATA = …;` as one line, and is valid JavaScript', () => {
    const code = renderScript('figma/cover.js', data);
    const raw = readFileSync('figma/cover.js', 'utf8').replace('__DATA__', JSON.stringify(data));
    expect(code.length).toBeLessThan(raw.length);
    expect(code.match(/^const DATA = (.*);$/m)?.[1]).toBe(JSON.stringify(data));
    expect(code.trimEnd().endsWith('return await __m();')).toBe(true);
    // a script body with top-level return/await parses as the body of an async function
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (c: string) => unknown;
    expect(() => new AsyncFunction(code)).not.toThrow();
  });

  it('still splits into parts by the DATA line', () => {
    const code = renderScript('figma/cover.js', data);
    const n = splitCount(code);
    expect(n).toBeGreaterThan(1);
    const last = scriptPart(code, n);
    expect(last).toContain('JSON.parse(Array.from');
    expect(last).not.toContain('item-3999');
  });

  it('leaves a script without a DATA line as it is', () => {
    const code = renderScript('figma/inspect.js', ['1:2'], '__IDS__');
    expect(code).toContain('["1:2"]');
  });
});
