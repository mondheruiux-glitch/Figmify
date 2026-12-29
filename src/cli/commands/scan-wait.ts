import { spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AppError } from '../../errors.js';
import { paths } from '../../paths.js';
import { shortHash, sleep } from '../../util.js';
import { emit } from '../output.js';

/**
 * A scan of a large site takes longer than Claude Code lets one command run (it stops a command after about ten
 * minutes in the background), and a stopped scan had to start over. So the scan runs in a process of its own, and
 * `lmcap scan` only waits for it: the same command again goes on waiting.
 */

/** Shorter than the ten minutes a command may take, however it is run. */
const WAIT_MS = 9 * 60_000;
/** The scan process touches its folder this often; one that has been silent for longer is gone. */
const BEAT_MS = 5000;
const SILENT_MS = 60_000;
/** An answer nobody read is still the answer for this long. */
const KEEP_MS = 60 * 60_000;

const WORKER = 'LMCAP_SCAN_WORKER';

interface Started {
  pid: number;
  argv: string[];
  at: number;
}

const read = (file: string) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};
const ageOf = (file: string) => {
  try {
    return Date.now() - statSync(file).mtimeMs;
  } catch {
    return Infinity;
  }
};

/** One folder per site and Figma file, whatever the other options are. */
export function scanFolder(home: string, argv: string[]): string | null {
  const { values } = parseArgs({
    args: argv,
    options: { url: { type: 'string' }, figma: { type: 'string' } },
    strict: false,
  });
  return values.url && values.figma
    ? join(home, 'scans', shortHash(`${String(values.url)} ${String(values.figma)}`))
    : null;
}

/** How far the scan is, from its progress lines: counts only. */
export function progressOf(lines: string): { pages: number; explored: number } {
  return {
    pages: (lines.match(/^\[discover \d+\] ✓/gm) ?? []).length,
    explored: new Set(lines.match(/^\[explore\] .+$/gm) ?? []).size,
  };
}

export async function scanCommand(
  argv: string[],
  o: { waitMs?: number; bin?: string; direct?: boolean } = {},
): Promise<void> {
  const own = process.env[WORKER];
  if (own) {
    const beat = setInterval(() => {
      try {
        utimesSync(join(own, 'beat'), new Date(), new Date());
      } catch {
        /* the folder is gone: the answer has no reader, the run itself is still useful */
      }
    }, BEAT_MS);
    try {
      const { scan } = await import('./scan.js');
      return await scan(argv);
    } finally {
      clearInterval(beat);
    }
  }
  const dir = scanFolder(paths().home, argv);
  // In a terminal the person watches it and stops it with Ctrl-C.
  if (!dir || (o.direct ?? process.stdout.isTTY)) {
    const { scan } = await import('./scan.js');
    return scan(argv);
  }
  const at = (name: string) => join(dir, name);
  const state = async (): Promise<'none' | 'running' | 'done' | 'dead'> => {
    if (!existsSync(at('started.json'))) return 'none';
    const { pid } = JSON.parse(read(at('started.json'))) as Started;
    if (alive(pid)) {
      // After the computer slept the last touch is old, but a living scan touches the folder again at once.
      if (ageOf(at('beat')) >= SILENT_MS) await sleep(BEAT_MS * 2);
      if (ageOf(at('beat')) < SILENT_MS) return 'running';
    }
    if (/\n$/.test(read(at('out')))) return 'done';
    return 'dead';
  };
  const same = () =>
    JSON.stringify((JSON.parse(read(at('started.json'))) as Started).argv) === JSON.stringify(argv);

  let was = await state();
  if (was === 'running' && !same()) {
    if (!argv.includes('--fresh')) {
      emit({
        scanning: true,
        otherOptions: true,
        hint: 'a scan of this site with other options is running; run it again with --fresh to replace it',
      });
      return;
    }
    process.kill((JSON.parse(read(at('started.json'))) as Started).pid, 'SIGTERM');
    was = 'none';
  }
  // An old answer, or one to other options, is not the answer to this command.
  if (was === 'done' && (!same() || ageOf(at('out')) > KEEP_MS)) was = 'none';
  if (was === 'none' || was === 'dead') {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(at('beat'), '');
    const [out, err] = [openSync(at('out'), 'a'), openSync(at('err'), 'a')];
    const bin = o.bin ?? fileURLToPath(new URL('../bin.js', import.meta.url));
    const child = spawn(process.execPath, [bin, 'scan', ...argv], {
      detached: true, // outlives this command
      stdio: ['ignore', out, err],
      env: { ...process.env, [WORKER]: dir, LMCAP_PROGRESS: '1' },
    });
    child.on('error', () => {}); // seen below as a scan that stopped
    child.unref();
    closeSync(out);
    closeSync(err);
    writeFileSync(
      at('started.json'),
      JSON.stringify({ pid: child.pid ?? 0, argv, at: Date.now() } satisfies Started),
    );
  }
  // The variable is for the end-to-end test, which cannot scan for nine minutes.
  const until = Date.now() + (o.waitMs ?? (Number(process.env.LMCAP_SCAN_WAIT_MS) || WAIT_MS));
  let now = await state();
  while (now === 'running' && Date.now() < until) {
    await sleep(500);
    now = await state();
  }
  if (now === 'running') {
    const { at: started } = JSON.parse(read(at('started.json'))) as Started;
    emit({
      scanning: true,
      minutes: Math.round((Date.now() - started) / 60_000),
      ...progressOf(read(at('err'))),
      hint: 'still scanning: run the same command again to go on waiting',
    });
    return;
  }
  const answer = read(at('out')).trimEnd().split('\n').at(-1) ?? '';
  rmSync(dir, { recursive: true, force: true });
  if (!answer) throw new AppError('LMC-RUN-003', undefined, true);
  process.stdout.write(`${answer}\n`);
  if ((JSON.parse(answer) as { ok?: boolean }).ok === false) process.exitCode = 1;
}
