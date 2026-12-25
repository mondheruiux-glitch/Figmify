/**
 * The names scripts travel under. Claude sends a one-line placeholder; the plugin's hook (`bin/hook.mjs`) swaps it for
 * the script lmcap saved on disk. The script starts with a marker line, so its answer can be matched to its step.
 * `bin/hook.mjs` has its own copy of these patterns, because it has to run without a build.
 */
const NAME = String.raw`(run_\d{14}_[A-Za-z0-9]+):([a-z][a-z0-9-]*(?::[a-z0-9-]+)*)#(\d+)\/(\d+)`;
const MARKER = new RegExp(`^// lmcap:${NAME}$`);

export interface Marker {
  run: string;
  step: string;
  part: number;
  total: number;
}

const nameOf = (m: Marker) => `lmcap:${m.run}:${m.step}#${m.part}/${m.total}`;

/**
 * What Claude sends as `use_figma` code. If no hook replaces it, Figma runs it and answers `{"placeholder":true}`.
 * The words are neutral on purpose: Claude once took a line with "hook missing" in it for the answer and never sent it.
 */
export const placeholder = (m: Marker) => `return { placeholder: true }; // ${nameOf(m)}`;
export const markerLine = (m: Marker) => `// ${nameOf(m)}`;

export function parseMarker(code: string): Marker | null {
  const m = MARKER.exec(code.split('\n', 1)[0]!.trim());
  return m ? { run: m[1]!, step: m[2]!, part: Number(m[3]), total: Number(m[4]) } : null;
}
