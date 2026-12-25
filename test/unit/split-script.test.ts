import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { cutText, MAX_CODE, scriptPart, splitCount } from '../../src/figma/split.js';
import { mockFigma } from './figma-mock.js';

const run = async (figma: unknown, code: string) =>
  (await vm.runInNewContext(`(async () => { ${code} })()`, { figma })) as unknown;

const script = (data: unknown) =>
  `// a step\nconst DATA = ${JSON.stringify(data)};\nreturn { n: DATA.items.length, last: DATA.items.at(-1), q: DATA.q };\n`;

describe('scripts over the use_figma limit', () => {
  it('a small script is one part and is returned unchanged', () => {
    const code = script({ items: [1], q: 'a' });
    expect(splitCount(code)).toBe(1);
    expect(scriptPart(code, 1)).toBe(code);
  });

  it('a big script is stashed in parts and the last part runs it with the same data', async () => {
    const items = Array.from({ length: 4000 }, (_, i) => `item "${i}" \\ quoted ✓`);
    const code = script({ items, q: 'x"y' });
    expect(code.length).toBeGreaterThan(MAX_CODE);
    const total = splitCount(code);
    expect(total).toBeGreaterThan(2);
    const figma = mockFigma();
    for (let p = 1; p < total; p++) {
      const part = scriptPart(code, p);
      expect(part.length).toBeLessThan(MAX_CODE);
      expect(await run(figma, part)).toMatchObject({ stashed: p });
    }
    const last = scriptPart(code, total);
    expect(last.length).toBeLessThan(MAX_CODE);
    expect(await run(figma, last)).toEqual({ n: 4000, last: items.at(-1), q: 'x"y' });
    // the stash is cleared once the script has read it
    const key = /'(stash:[0-9a-f]+:)1'/.exec(scriptPart(code, 1))![1]!;
    expect(figma.root.getSharedPluginData('lmcap', `${key}1`)).toBe('');
    // another script keeps its parts under another name, so both can run at the same time
    expect(scriptPart(script({ items, q: 'other' }), 1)).not.toContain(key);
  });

  it('never cuts an emoji in two', () => {
    const text = 'a🎬'.repeat(500);
    for (const size of [2, 3, 7, 100]) {
      const parts = cutText(text, size);
      expect(parts.join('')).toBe(text);
      expect(parts.every((x) => x.length <= size && !/[\ud800-\udbff]$/.test(x))).toBe(true);
    }
  });

  it('rejects a part outside the range and a script with nothing to split', () => {
    const code = script({ items: Array.from({ length: 4000 }, (_, i) => `item ${i} xxxxxxxx`), q: '' });
    expect(() => scriptPart(code, 0)).toThrow(/LMC-ORG-002/);
    expect(() => scriptPart(code, splitCount(code) + 1)).toThrow(/--part 1\./);
    expect(() => splitCount('x'.repeat(MAX_CODE + 1))).toThrow(/no DATA line/);
  });
});
