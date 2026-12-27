import type { JobRow } from './store/db.js';

/** Fewer finished screens than this say nothing yet about how long the rest will take. */
const ENOUGH = 5;

export interface Eta {
  screensLeft: number;
  minutes: number;
}

/**
 * How long the captures still need: the screens left × the median time one has taken in this run. The time is the
 * one a screen really cost (`wallMs`: loading, shrinking, sending and the waits in between), not only its upload.
 */
export function etaOf(jobs: Array<Pick<JobRow, 'status' | 'timings'>>): Eta | null {
  const times = jobs
    .filter((j) => j.status === 'completed' || j.status === 'submitted')
    .flatMap((j) => (j.timings?.wallMs ? [j.timings.wallMs] : []))
    .sort((a, b) => a - b);
  const screensLeft = jobs.filter((j) => j.status === 'queued' || j.status === 'capturing').length;
  if (times.length < ENOUGH || !screensLeft) return null;
  const mid = times.length >> 1;
  const median = times.length % 2 ? times[mid]! : (times[mid - 1]! + times[mid]!) / 2;
  return { screensLeft, minutes: Math.max(1, Math.ceil((screensLeft * median) / 60_000)) };
}
