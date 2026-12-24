import { describe, expect, it } from 'vitest';
import { verdict, type InspectRow } from '../../src/figma/verify.js';

const base = (o: Partial<InspectRow> = {}): InspectRow => ({
  id: '1:2',
  total: 25,
  counts: { FRAME: 10, TEXT: 4 },
  imageFills: 2,
  emptyBlocks: 0,
  hiddenText: 0,
  rasterOnly: false,
  ...o,
});

describe('verdict', () => {
  it.each([
    ['ok', base(), true, true, []],
    [
      'raster only',
      base({ rasterOnly: true, total: 2, counts: { FRAME: 1, TEXT: 0 } }),
      true,
      false,
      ['raster-only frame', 'too few layers', 'text became pixels'],
    ],
    ['missing', { id: '1:2', missing: true }, true, false, ['node missing in Figma']],
    ['too few layers', base({ total: 2, counts: { FRAME: 1, TEXT: 1 } }), true, false, ['too few layers']],
    ['one hidden text is fine', base({ hiddenText: 1 }), true, true, []],
    ['many hidden texts', base({ hiddenText: 5 }), true, false, ['5 hidden text nodes']],
    ['empty blocks', base({ emptyBlocks: 2 }), true, false, ['2 empty blocks']],
    ['text lost', base({ counts: { FRAME: 10, TEXT: 0 } }), true, false, ['text became pixels']],
  ])('%s', (_label, row, hadText, expectedOk, expectedReasons) => {
    const res = verdict(row, hadText);
    expect(res.ok).toBe(expectedOk);
    expect(res.reasons).toEqual(expectedReasons);
  });
});
