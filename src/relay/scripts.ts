import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileHasCode, organizeScript, type StepOptions } from '../cli/commands/organize.js';
import type { RunConfig } from '../config/schema.js';
import { AppError } from '../errors.js';
import { auditData } from '../figma/audit.js';
import { kitAuditData } from '../figma/design-data.js';
import { arrangeData, engineOf, renderScript, renderStep, setupData } from '../figma/organizer.js';
import { MAX_CODE, scriptPart, splitCount } from '../figma/split.js';
import { templateData, type TreeName } from '../figma/template-data.js';
import { paths } from '../paths.js';
import type { RunRow, Store } from '../store/db.js';
import { loadBlueprint } from '../structure/blueprint.js';
import { markerLine, placeholder } from './marker.js';
import { piecesOf } from './pieces.js';

export interface Relay {
  store: Store;
  run: RunRow;
  config: RunConfig;
}

export const TEMPLATE_FILE = 'figma/template-install.js';
/** Frames one inspect script checks: more would make the call slow. */
export const INSPECT_FRAMES = 50;

export const inspectIds = (store: Store, runId: string) =>
  store
    .listJobs(runId)
    .filter((j) => j.status === 'completed' && j.nodeId)
    .map((j) => j.nodeId!);

/** The full code of any step lmcap runs in Figma. */
export function scriptOf({ store, run, config }: Relay, step: string, opts: StepOptions = {}): string {
  const [kind, arg = '', piece = ''] = step.split(':');
  switch (kind) {
    case 'setup':
      return renderScript('figma/organize.js', setupData(run, store.listRoutes(run.id, 'keep'), store));
    case 'arrange':
      return renderScript('figma/organize.js', arrangeData(store, run.id, config));
    case 'inspect': {
      const from = Number(arg || 0);
      const ids = inspectIds(store, run.id).slice(from, from + INSPECT_FRAMES);
      return renderScript('figma/inspect.js', ids, '__IDS__');
    }
    case 'template':
      if (arg !== 'check' && arg !== 'tag' && arg !== 'install')
        throw new AppError('LMC-RUN-002', 'template needs check, tag or install');
      // Check, tag and install share one engine: the file keeps it, so it is sent once.
      return renderStep(
        TEMPLATE_FILE,
        templateData(arg, piece ? [piece as TreeName] : undefined),
        !opts.withCode && fileHasCode(store, run.id, engineOf(TEMPLATE_FILE)!.hash),
      ).code;
    case 'kit-audit':
      return renderScript('figma/kit-audit.js', kitAuditData(store, run.id, config));
    case 'audit':
      return renderScript(
        'figma/audit.js',
        auditData(store, run.id, config, loadBlueprint(store, run.id, config), step),
      );
    default:
      return organizeScript(store, run.id, config, step, opts);
  }
}

const dirOf = (runId: string) => join(paths().relay, runId);
const fileOf = (runId: string, step: string, part: number | 'all') =>
  join(dirOf(runId), `${step.replaceAll(':', '~')}.${part}.js`);

function save(run: RunRow, step: string, part: number | 'all', code: string) {
  const dir = dirOf(run.id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // The hook replaces a placeholder only when the call goes to this file.
  writeFileSync(join(dir, 'run.json'), JSON.stringify({ fileKey: run.fileKey }), { mode: 0o600 });
  writeFileSync(fileOf(run.id, step, part), code, { mode: 0o600 });
}

/** Saves a step's script where the hook finds it, and returns how many calls it takes. */
export function stage(run: RunRow, step: string, code: string): number {
  // room for the marker line
  const total = code.length <= MAX_CODE ? 1 : splitCount(code);
  for (let part = 1; part <= total; part++)
    save(run, step, part, `${markerLine({ run: run.id, step, part, total })}\n${scriptPart(code, part)}`);
  return total;
}

export const stageWhole = (run: RunRow, step: string, code: string): number => {
  save(run, step, 'all', code);
  return piecesOf(code).pieces.length;
};

function load(runId: string, step: string, part: number | 'all'): string | null {
  try {
    return readFileSync(fileOf(runId, step, part), 'utf8');
  } catch {
    return null;
  }
}
export const stagedPart = (runId: string, step: string, part: number) => load(runId, step, part);
export const stagedWhole = (runId: string, step: string) => load(runId, step, 'all');

/** An answered script is removed, so the same placeholder cannot run twice. */
export function unstage(runId: string, step: string, part: number | 'all'): void {
  rmSync(fileOf(runId, step, part), { force: true });
}

export const callFor = (runId: string, step: string, part: number, total: number) =>
  placeholder({ run: runId, step, part, total });
