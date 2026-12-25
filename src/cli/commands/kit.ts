import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { allowedFrames, currentKit, resetKit, saveKit } from '../../design/kit-state.js';
import { KitSchema, type Kit, type Part } from '../../design/kit-types.js';
import { AppError } from '../../errors.js';
import type { RunConfig } from '../../config/schema.js';
import type { Store } from '../../store/db.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

export function validateKit(store: Store, runId: string, input: unknown): Kit {
  const parsed = KitSchema.safeParse(input);
  if (!parsed.success)
    throw new AppError(
      'LMC-KIT-001',
      parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.')}: ${i.message}`.slice(0, 80))
        .join('; '),
    );
  const frames = allowedFrames(store, runId);
  const strange = (p: Part): boolean =>
    p.p === 'frame' ? p.kids.some(strange) : 'src' in p && !frames.has(p.src[0]);
  const keys = new Set<string>();
  for (const s of parsed.data.sets) {
    if (keys.has(s.key)) throw new AppError('LMC-KIT-001', `duplicate set key ${s.key.slice(0, 30)}`);
    keys.add(s.key);
    const vk = new Set<string>();
    for (const v of s.variants) {
      if (vk.has(v.key)) throw new AppError('LMC-KIT-001', `duplicate variant in ${s.key.slice(0, 30)}`);
      vk.add(v.key);
      if (strange(v.part))
        throw new AppError(
          'LMC-KIT-001',
          `a variant of ${s.key.slice(0, 30)} takes a picture from a screen that is not in this run`,
        );
    }
  }
  return parsed.data;
}

export function kitSummary(kit: Kit, extra: { edited: boolean; missing: number; total: number }) {
  return {
    sets: kit.sets.length,
    variants: kit.sets.reduce((n, s) => n + s.variants.length, 0),
    edited: extra.edited,
    missingFacts: extra.missing,
    screens: extra.total,
    names: kit.sets.slice(0, 12).map((s) => `${s.level}: ${s.name} (${s.variants.length})`),
  };
}

export function kitCommand(
  store: Store,
  runId: string,
  config: RunConfig,
  opts: { reset?: boolean; set?: string },
) {
  if (opts.reset) resetKit(store, runId);
  if (opts.set) {
    let input: unknown;
    try {
      input = JSON.parse(readFileSync(opts.set, 'utf8'));
    } catch {
      throw new AppError('LMC-KIT-001', 'the file is not readable JSON');
    }
    saveKit(store, runId, validateKit(store, runId, input));
  }
  return currentKit(store, runId, config);
}

/** lmcap kit --run R [--raw | --set FILE | --reset] */
export async function kit(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      run: { type: 'string' },
      set: { type: 'string' },
      reset: { type: 'boolean', default: false },
      raw: { type: 'boolean', default: false },
    },
    strict: true,
  });
  const { store, run, config } = openRun(values.run);
  try {
    const st = kitCommand(store, run.id, config, { reset: values.reset, set: values.set });
    if (values.raw) process.stdout.write(JSON.stringify(st.kit) + '\n');
    else emit({ run: run.id, ...kitSummary(st.kit, st) });
  } finally {
    store.close();
  }
}
