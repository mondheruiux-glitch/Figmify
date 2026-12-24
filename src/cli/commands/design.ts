import { parseArgs } from 'node:util';
import { RunConfigSchema, type RunConfig } from '../../config/schema.js';
import { AppError } from '../../errors.js';
import type { Store } from '../../store/db.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

const FLAGS = ['tokens', 'components', 'swap', 'kit', 'icons'] as const;

/** Turn design steps on or off for an existing run. Returns the design block after the change. */
export function setDesign(
  store: Store,
  runId: string,
  config: RunConfig,
  change: Partial<Record<(typeof FLAGS)[number], string | undefined>>,
): RunConfig['design'] {
  const design = { ...config.design };
  for (const k of FLAGS) {
    const v = change[k];
    if (v === undefined) continue;
    if (v !== 'true' && v !== 'false') throw new AppError('LMC-CFG-001', `--${k} must be true or false`);
    design[k] = v === 'true';
  }
  const next = RunConfigSchema.parse({ ...config, design });
  store.setRunConfig(runId, next);
  return next.design;
}

/** lmcap design --run R [--tokens true|false] [--components true|false] [--swap true|false] [--kit true|false] [--icons true|false] */
export async function design(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      run: { type: 'string' },
      tokens: { type: 'string' },
      components: { type: 'string' },
      swap: { type: 'string' },
      kit: { type: 'string' },
      icons: { type: 'string' },
    },
    strict: true,
  });
  const { store, run, config } = openRun(values.run);
  try {
    const d = setDesign(store, run.id, config, values);
    emit({
      run: run.id,
      tokens: d.tokens,
      components: d.components,
      swap: d.swap,
      kit: d.kit,
      icons: d.icons,
    });
  } finally {
    store.close();
  }
}
