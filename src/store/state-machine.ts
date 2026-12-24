import { AppError } from '../errors.js';

export type JobStatus = 'queued' | 'capturing' | 'submitted' | 'completed' | 'failed' | 'skipped';
export interface JobState {
  status: JobStatus;
  attempts: number;
  polls: number;
  captureId: string | null;
  nodeId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  skipReason: string | null;
  duplicateOf: string | null;
}
export type JobEvent =
  | { type: 'assign'; captureId: string }
  | { type: 'submitted' }
  | { type: 'poll-pending' }
  | { type: 'completed'; nodeId: string | null }
  | { type: 'failed'; code: string; message: string; retryable: boolean }
  | { type: 'skip'; reason: string; duplicateOf: string | null }
  | { type: 'resume' }
  | { type: 'recapture' };
export interface Limits {
  maxAttempts: number;
  maxPolls: number;
}

const bad = (s: JobState, e: JobEvent) => new AppError('LMC-RUN-002', `${e.type} from ${s.status}`);

function retryOrFail(s: JobState, code: string, message: string, retryable: boolean, l: Limits): JobState {
  const base = { ...s, captureId: null, polls: 0, errorCode: code, errorMessage: message.slice(0, 300) };
  return retryable && s.attempts < l.maxAttempts
    ? { ...base, status: 'queued' }
    : { ...base, status: 'failed' };
}

export function transition(s: JobState, e: JobEvent, l: Limits): JobState {
  switch (e.type) {
    case 'assign':
      if (s.status !== 'queued') throw bad(s, e);
      return {
        ...s,
        status: 'capturing',
        captureId: e.captureId,
        attempts: s.attempts + 1,
        polls: 0,
        errorCode: null,
        errorMessage: null,
      };
    case 'submitted':
      if (s.status !== 'capturing') throw bad(s, e);
      return { ...s, status: 'submitted' };
    case 'poll-pending': {
      if (s.status !== 'submitted') throw bad(s, e);
      const polls = s.polls + 1;
      return polls >= l.maxPolls
        ? {
            ...s,
            polls,
            status: 'failed',
            errorCode: 'LMC-FIG-002',
            errorMessage: `still pending after ${polls} polls`,
          }
        : { ...s, polls };
    }
    case 'completed':
      if (s.status !== 'submitted') throw bad(s, e);
      return { ...s, status: 'completed', nodeId: e.nodeId };
    case 'failed':
      if (s.status === 'queued')
        return retryOrFail({ ...s, attempts: s.attempts + 1 }, e.code, e.message, e.retryable, l);
      if (s.status !== 'capturing' && s.status !== 'submitted') throw bad(s, e);
      return retryOrFail(s, e.code, e.message, e.retryable, l);
    case 'skip':
      if (s.status !== 'queued') throw bad(s, e);
      return { ...s, status: 'skipped', skipReason: e.reason, duplicateOf: e.duplicateOf };
    case 'resume':
      return s.status === 'capturing' ? { ...s, status: 'queued', captureId: null } : s;
    case 'recapture':
      return {
        ...s,
        status: 'queued',
        captureId: null,
        nodeId: null,
        attempts: 0,
        polls: 0,
        errorCode: null,
        errorMessage: null,
        skipReason: null,
        duplicateOf: null,
      };
  }
}
