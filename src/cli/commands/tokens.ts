import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { currentTokens, saveTokens } from '../../design/state.js';
import { TokenSetSchema, type TokenSet } from '../../design/types.js';
import { AppError } from '../../errors.js';
import type { RunConfig } from '../../config/schema.js';
import type { Store } from '../../store/db.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

export function validateTokens(input: unknown): TokenSet {
  const parsed = TokenSetSchema.safeParse(input);
  if (!parsed.success)
    throw new AppError(
      'LMC-TOK-001',
      parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.')}: ${i.message}`.slice(0, 80))
        .join('; '),
    );
  return parsed.data;
}

export function tokensSummary(set: TokenSet, source: string) {
  return {
    source,
    colors: set.colors.length,
    semantic: set.semantic.length,
    text: set.text.length,
    space: set.space.length,
    radius: set.radius.length,
    shadows: set.shadows.length,
    skippedFonts: set.text.filter((t) => !t.installed).length,
    // Uses of a spacing or radius that fits no token: those layers keep their own value.
    offScale: (set.raw?.space ?? 0) + (set.raw?.radius ?? 0),
    firstColors: (set.semantic.length
      ? set.semantic.map((s) => ({ name: s.name, hex: set.colors.find((c) => c.name === s.ref)!.hex }))
      : set.colors
    )
      .slice(0, 8)
      .map((c) => `${c.name} ${c.hex}`),
  };
}

export function tokensCommand(
  store: Store,
  runId: string,
  config: RunConfig,
  opts: { reset?: boolean; set?: string },
): { set: TokenSet; source: string } {
  if (opts.set) {
    let input: unknown;
    try {
      input = JSON.parse(readFileSync(opts.set, 'utf8'));
    } catch {
      throw new AppError('LMC-TOK-001', 'the file is not readable JSON');
    }
    const set = validateTokens(input);
    saveTokens(store, runId, set, 'edited');
    return { set, source: 'edited' };
  }
  return currentTokens(store, runId, config, opts.reset);
}

/** lmcap tokens --run R [--raw | --set FILE | --reset] */
export async function tokens(argv: string[]): Promise<void> {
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
    const { set, source } = tokensCommand(store, run.id, config, { reset: values.reset, set: values.set });
    if (values.raw) process.stdout.write(JSON.stringify(set) + '\n');
    else emit({ run: run.id, ...tokensSummary(set, source) });
  } finally {
    store.close();
  }
}
