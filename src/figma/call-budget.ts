import type { Store } from '../store/db.js';

/** One ticket and, on average, a little over one poll. A target, not yet measured on real Figma. */
export const CALLS_PER_SCREEN = 2.2;
/** Probe, setup, arrange, inspect and the organize steps. */
export const CALLS_AROUND_A_RUN = 30;

export const estimateCalls = (screens: number) => Math.ceil(screens * CALLS_PER_SCREEN) + CALLS_AROUND_A_RUN;

/** How long after a ticket or a "still pending" answer a capture is worth asking about. */
export const pollAfterMs = (pollIntervalMs: number, polls: number) => pollIntervalMs * (2 + polls);

/** Capture calls a run has made so far: tickets and polls. Calls refused by Figma are not in it. */
export function captureCalls(store: Store, runId: string): number {
  return store
    .listEvents(runId, 'figma.calls')
    .reduce((n, e) => n + Number(e.data?.tickets ?? 0) + Number(e.data?.polls ?? 0), 0);
}
