import type { RunConfig } from './schema.js';

/** The options that decide what a scan finds: flag or setting name → how to read it. */
const COMPARED: Array<[string, (c: RunConfig) => unknown]> = [
  ['--viewports', (c) => c.viewports.map((v) => v.id)],
  ['--max-pages', (c) => c.discovery.maxPages],
  ['--samples', (c) => c.discovery.samplesPerTemplate],
  ['--one-of', (c) => c.discovery.oneOf],
  ['--max-depth', (c) => c.discovery.maxDepth],
  ['--include', (c) => c.scope.include],
  ['--exclude', (c) => c.scope.exclude],
  ['interactions', (c) => c.interactions],
  ['design', (c) => c.design],
];

export interface ChangedOption {
  option: string;
  /** What the unfinished run uses, and what this call asked for. */
  run: string;
  now: string;
}

/** Options of this call that a resumed run does not take, because it was planned without them. */
export function changedOptions(run: RunConfig, now: RunConfig): ChangedOption[] {
  const show = (v: unknown) => JSON.stringify(v)?.slice(0, 80) ?? 'unset';
  return COMPARED.flatMap(([option, read]) => {
    const a = show(read(run));
    const b = show(read(now));
    return JSON.stringify(read(run)) === JSON.stringify(read(now)) ? [] : [{ option, run: a, now: b }];
  });
}
