import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { paths } from '../paths.js';

// What `bin/hook.mjs` may approve for the user, written down by lmcap before Claude makes the call.
// The hook reads these files and nothing else: a call that is not in them is asked about as usual.

/** The Figma file `preflight` was given, and the check script printed for it. */
export interface StartNote {
  fileKey: string;
  at: number;
  probe?: string;
}

const startFile = () => join(paths().relay, 'start.json');
const write = (dir: string, name: string, data: unknown) => {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, name), JSON.stringify(data), { mode: 0o600 });
};

/** `lmcap preflight`: the user named this file, so looking at it needs no second question. */
export function noteStart(fileKey: string): void {
  write(paths().relay, 'start.json', { fileKey, at: Date.now() } satisfies StartNote);
}

/** `lmcap figma-script probe-file`: the one script that is sent before there is a run. */
export function noteProbe(probe: string): void {
  let note: StartNote;
  try {
    note = JSON.parse(readFileSync(startFile(), 'utf8')) as StartNote;
  } catch {
    return; // no preflight, so no file to send it to
  }
  write(paths().relay, 'start.json', { ...note, probe: probe.trim() });
}

/** `lmcap next`: the only capture calls it asked for. */
export function noteCaptures(run: { id: string; fileKey: string }, nodeIds: string[], captureIds: string[]) {
  write(join(paths().relay, run.id), 'captures.json', {
    fileKey: run.fileKey,
    at: Date.now(),
    nodeIds: [...new Set(nodeIds)],
    captureIds,
  });
}
