import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { AppError } from '../../errors.js';
import { renderScript } from '../../figma/organizer.js';
import { scriptPart, splitCount } from '../../figma/split.js';
import { describeCheck } from '../../figma/audit.js';
import {
  advance,
  auditOf,
  onlyChecked,
  setPiecesMode,
  settle,
  singleCalls,
  startPass,
  wholeScript,
} from '../../relay/driver.js';
import { noteProbe } from '../../relay/approvals.js';
import { answerOf } from '../../relay/hook.js';
import { piecesOf } from '../../relay/pieces.js';
import { scriptOf } from '../../relay/scripts.js';
import { shortHash } from '../../util.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

/**
 * lmcap figma-script <step>: prints a step's whole script. A run uses it only for `probe-file`, before there is a
 * run; the rest is for looking at what goes to Figma.
 */
export async function figmaScript(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      run: { type: 'string' },
      part: { type: 'string' },
      url: { type: 'string' },
      'with-code': { type: 'boolean' },
    },
    allowPositionals: true,
    strict: true,
  });
  const step = positionals[0];
  if (!step) throw new AppError('LMC-RUN-002', 'figma-script needs a step, for example structure or cover');
  if (step === 'probe-file') {
    if (!values.url) throw new AppError('LMC-RUN-002', 'probe-file needs --url <site>');
    const data = { host: new URL(values.url).host, nonce: shortHash(randomUUID()) };
    const probe = renderScript('figma/probe-file.js', data);
    noteProbe(probe);
    process.stdout.write(probe + '\n');
    return;
  }
  const r = openRun(values.run);
  try {
    const code = scriptOf(r, step, { withCode: values['with-code'] === true });
    if (splitCount(code) > 1 && values.part === undefined)
      throw new AppError(
        'LMC-ORG-002',
        `it is ${code.length} characters: use --part 1 to --part ${splitCount(code)}`,
      );
    process.stdout.write((values.part === undefined ? code : scriptPart(code, Number(values.part))) + '\n');
  } finally {
    r.store.close();
  }
}

/** lmcap figma-call setup|arrange|inspect: the use_figma calls to send for one of these steps. */
export async function figmaCall(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, 'no-hooks': { type: 'boolean' } },
    allowPositionals: true,
    strict: true,
  });
  const r = openRun(values.run);
  try {
    if (values['no-hooks']) setPiecesMode(r);
    const { sends } = singleCalls(r, positionals[0] ?? '');
    if (sends.some((s) => 'print' in s)) emit({ run: r.run.id, steps: sends });
    else emit({ run: r.run.id, calls: sends.flatMap((s) => ('calls' in s ? s.calls : [])) });
  } finally {
    r.store.close();
  }
}

/** lmcap organize-next: what Figma runs next to organize the file, until `finished`. */
export async function organizeNext(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      run: { type: 'string' },
      'no-hooks': { type: 'boolean' },
      again: { type: 'boolean' },
      all: { type: 'boolean' },
      'rebuild-kit': { type: 'boolean' },
      force: { type: 'boolean' },
    },
    strict: true,
  });
  const r = openRun(values.run);
  try {
    if (values['no-hooks']) setPiecesMode(r);
    if (values.again || values.all || values['rebuild-kit'])
      startPass(r, {
        ...(values.all ? { all: true } : {}),
        ...(values['rebuild-kit'] ? { rebuild: true } : {}),
        ...(values.force ? { force: true } : {}),
      });
    // After a check on its own, this command goes back to building.
    else if (onlyChecked(r)) startPass(r);
    emit({ run: r.run.id, ...advance(r) });
  } finally {
    r.store.close();
  }
}

/** lmcap audit: the calls that check the file as it is now. --show prints every check of the last audit. */
export async function audit(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, show: { type: 'boolean' }, 'no-hooks': { type: 'boolean' } },
    strict: true,
  });
  const r = openRun(values.run);
  try {
    if (values.show) {
      const a = auditOf(r);
      if (!a) throw new AppError('LMC-ORG-008');
      emit({
        run: r.run.id,
        ok: a.ok,
        passed: a.passed,
        of: a.of,
        checks: a.checks.map((c) => ({
          check: c.id,
          ok: c.ok,
          level: c.level,
          result: describeCheck(c),
          ...(c.at.length ? { layers: c.at } : {}),
        })),
      });
      return;
    }
    if (values['no-hooks']) setPiecesMode(r);
    startPass(r, { audit: true });
    emit({ run: r.run.id, ...advance(r) });
  } finally {
    r.store.close();
  }
}

/**
 * lmcap figma-piece --step S [--pieces 2,5]: without hooks, prints a step's script as small checked scripts, each after
 * a `//==== piece N ====` line, and last the one that runs the step.
 */
export async function figmaPiece(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, step: { type: 'string' }, pieces: { type: 'string' } },
    strict: true,
  });
  const { store, run } = openRun(values.run);
  try {
    const { pieces, run: last } = piecesOf(wholeScript(run.id, values.step ?? ''));
    const wanted = values.pieces?.split(',').map(Number) ?? pieces.map((_, i) => i + 1);
    for (const n of wanted)
      if (!pieces[n - 1]) throw new AppError('LMC-RUN-002', `pieces go from 1 to ${pieces.length}`);
    const out = wanted.map((n) => `//==== piece ${n} ====\n${pieces[n - 1]}`);
    process.stdout.write([...out, `//==== run ====\n${last}`].join('\n') + '\n');
  } finally {
    store.close();
  }
}

/** lmcap figma-answer --step S --json R | --file F: records an answer by hand, as the hook does by itself. */
export async function figmaAnswer(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      run: { type: 'string' },
      step: { type: 'string' },
      json: { type: 'string' },
      file: { type: 'string' },
    },
    strict: true,
  });
  if (!values.step) throw new AppError('LMC-RUN-002', 'figma-answer needs --step');
  let text = values.json ?? '';
  if (values.file) {
    try {
      text = readFileSync(values.file, 'utf8');
    } catch {
      throw new AppError('LMC-ORG-001', 'the answer file cannot be read');
    }
  }
  const r = openRun(values.run);
  try {
    emit(settle(r, values.step, answerOf([text])));
  } finally {
    r.store.close();
  }
}
