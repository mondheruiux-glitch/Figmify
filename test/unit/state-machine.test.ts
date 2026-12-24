import { describe, expect, it } from 'vitest';
import { transition, type JobState } from '../../src/store/state-machine.js';

const L = { maxAttempts: 3, maxPolls: 10 };
const q: JobState = {
  status: 'queued',
  attempts: 0,
  polls: 0,
  captureId: null,
  nodeId: null,
  errorCode: null,
  errorMessage: null,
  skipReason: null,
  duplicateOf: null,
};

describe('job state machine', () => {
  it('runs the happy path', () => {
    let s = transition(q, { type: 'assign', captureId: 'abcdefgh1' }, L);
    expect(s).toMatchObject({ status: 'capturing', attempts: 1, captureId: 'abcdefgh1' });
    s = transition(s, { type: 'submitted' }, L);
    s = transition(s, { type: 'poll-pending' }, L);
    expect(s).toMatchObject({ status: 'submitted', polls: 1 });
    s = transition(s, { type: 'completed', nodeId: '1:2' }, L);
    expect(s).toMatchObject({ status: 'completed', nodeId: '1:2' });
  });

  it('burns the capture ID and requeues a retryable upload failure', () => {
    const s = transition(
      transition(q, { type: 'assign', captureId: 'abcdefgh1' }, L),
      { type: 'failed', code: 'LMC-CAP-002', message: 'x', retryable: true },
      L,
    );
    expect(s).toMatchObject({ status: 'queued', captureId: null, errorCode: 'LMC-CAP-002' });
  });

  it('fails for good after maxAttempts', () => {
    let s = q;
    for (let i = 0; i < 3; i++) {
      s = transition(s, { type: 'assign', captureId: `abcdefgh${i}` }, L);
      s = transition(s, { type: 'failed', code: 'LMC-CAP-002', message: 'x', retryable: true }, L);
    }
    expect(s.status).toBe('failed');
  });

  it('counts a failure before any ID as an attempt (navigation errors)', () => {
    const s = transition(q, { type: 'failed', code: 'LMC-NAV-001', message: 'x', retryable: true }, L);
    expect(s).toMatchObject({ status: 'queued', attempts: 1 });
  });

  it('gives up polling after maxPolls without requeueing (it may still land)', () => {
    let s = transition(
      transition(q, { type: 'assign', captureId: 'abcdefgh1' }, L),
      { type: 'submitted' },
      L,
    );
    for (let i = 0; i < 10; i++) s = transition(s, { type: 'poll-pending' }, L);
    expect(s).toMatchObject({ status: 'failed', errorCode: 'LMC-FIG-002' });
  });

  it('resume sends unconfirmed captures back to the queue', () => {
    const s = transition(transition(q, { type: 'assign', captureId: 'abcdefgh1' }, L), { type: 'resume' }, L);
    expect(s).toMatchObject({ status: 'queued', captureId: null });
  });

  it('rejects illegal moves', () => {
    expect(() => transition(q, { type: 'submitted' }, L)).toThrow(/LMC-RUN-002/);
    expect(() =>
      transition({ ...q, status: 'completed' }, { type: 'assign', captureId: 'abcdefgh1' }, L),
    ).toThrow(/LMC-RUN-002/);
  });
});
