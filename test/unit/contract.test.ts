import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assertCaptureId,
  checkDrift,
  endpointFor,
  endpointPrefix,
  FigmaContractSchema,
  loadContract,
  parseGenerateResponse,
} from '../../src/figma/contract.js';

const contract = loadContract('contract/figma-contract.json');

describe('figma contract', () => {
  it('loads the recorded contract', () => {
    expect(contract.version).toBe(1);
    expect(contract.endpointTemplate).toContain('{captureId}');
  });

  it('builds the endpoint and its prefix', () => {
    const c = FigmaContractSchema.parse({
      ...contract,
      endpointTemplate: 'https://x.test/c/{captureId}/submit',
    });
    expect(endpointFor(c, 'abcDEF123_-')).toBe('https://x.test/c/abcDEF123_-/submit');
    expect(endpointPrefix(c)).toBe('https://x.test/c/');
  });

  it('rejects malformed capture IDs (they reach JS and shell)', () => {
    expect(() => assertCaptureId(contract, 'abc"; rm -rf /')).toThrow(/LMC-CAP-005/);
    expect(assertCaptureId(contract, 'abcdefgh1234')).toBe('abcdefgh1234');
  });

  it('parses the recorded generate answer and reports no drift', () => {
    const text = readFileSync('contract/generate-response.txt', 'utf8');
    const parsed = parseGenerateResponse(text);
    expect(parsed.captureId).toMatch(new RegExp(contract.captureIdPattern));
    expect(checkDrift(contract, text)).toEqual([]);
  });

  it('reports drift when the script URL changes', () => {
    const text = `captureId: abcdefgh1234 load https://cdn.example/other.js`;
    expect(checkDrift(contract, text)).toContain('scriptUrl');
  });
});
