import { describe, expect, it } from 'vitest';
import { parsePairs, parseRecordArgs } from '../../src/cli/run-context.js';

describe('record/capture args', () => {
  it('parses statuses, keeping colons in node IDs', () => {
    expect(
      parseRecordArgs(['j_a=completed:12:40', 'j_b=completed', 'j_c=pending', 'j_d=failed:rate limit hit']),
    ).toEqual([
      { job: 'j_a', kind: 'completed', nodeId: '12:40' },
      { job: 'j_b', kind: 'completed', nodeId: null },
      { job: 'j_c', kind: 'pending' },
      { job: 'j_d', kind: 'failed', message: 'rate limit hit' },
    ]);
  });
  it('rejects junk', () => {
    expect(() => parseRecordArgs(['nope'])).toThrow(/LMC-RUN-002/);
    expect(() => parseRecordArgs(['j_a=completed:<script>'])).toThrow(/LMC-RUN-002/);
  });
  it('parses capture pairs', () => {
    expect(parsePairs(['j_a=abcDEF12345'])).toEqual([{ jobId: 'j_a', captureId: 'abcDEF12345' }]);
    expect(() => parsePairs(['j_a'])).toThrow(/LMC-RUN-002/);
  });
});
