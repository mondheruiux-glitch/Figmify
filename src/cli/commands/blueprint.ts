import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { AppError } from '../../errors.js';
import {
  blueprintSummary,
  buildBlueprint,
  loadBlueprint,
  validateBlueprint,
} from '../../structure/blueprint.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

/** lmcap blueprint --run R [--raw | --set FILE | --reset] */
export async function blueprint(argv: string[]): Promise<void> {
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
    if (values.reset) store.setBlueprint(run.id, 'auto', buildBlueprint(store, run.id, config));
    if (values.set) {
      let input: unknown;
      try {
        input = JSON.parse(readFileSync(values.set, 'utf8'));
      } catch {
        throw new AppError('LMC-BLU-001', 'the file is not readable JSON');
      }
      store.setBlueprint(run.id, 'edited', validateBlueprint(input, store, run.id));
    }
    const bp = loadBlueprint(store, run.id, config);
    if (values.raw) {
      process.stdout.write(JSON.stringify(bp) + '\n');
      return;
    }
    emit({ run: run.id, source: store.getBlueprint(run.id)!.source, ...blueprintSummary(bp, store, run.id) });
  } finally {
    store.close();
  }
}
