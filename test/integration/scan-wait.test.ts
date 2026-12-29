import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { progressOf, scanCommand, scanFolder } from '../../src/cli/commands/scan-wait.js';

const ARGS = ['--url', 'https://s.test/', '--figma', 'https://figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x'];

/** A stand-in for the CLI: it "scans" for `ms`, then prints an answer or dies without one. */
function fakeCli(home: string, body: string) {
  const file = join(home, 'cli.mjs');
  writeFileSync(
    file,
    `import { appendFileSync } from 'node:fs';
     appendFileSync(${JSON.stringify(join(home, 'starts'))}, 'x');
     process.stderr.write('[discover 1] ✓ /\\n[discover 2] · /b\\n[discover 3] ✓ /c\\n[explore] / (desktop)\\n');
     ${body}`,
  );
  return file;
}
const starts = (home: string) => readFileSync(join(home, 'starts'), 'utf8').length;
const answerAfter = (ms: number, answer = '{"run":"run_1","jobs":3}') =>
  `setTimeout(() => process.stdout.write('${answer}\\n'), ${ms});`;

describe('lmcap scan runs on its own and the command waits for it', () => {
  let home = '';
  let out: string[] = [];
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'lmcap-wait-'));
    vi.stubEnv('LMCAP_HOME', home);
    out = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((s) => (out.push(String(s)), true));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.exitCode = 0;
  });
  const run = async (argv: string[], bin: string, waitMs: number) => {
    await scanCommand(argv, { bin, waitMs, direct: false });
    return JSON.parse(out.at(-1)!) as Record<string, unknown>;
  };

  it('a scan longer than the wait is not started again: the same command goes on waiting and gets the answer', async () => {
    const bin = fakeCli(home, answerAfter(2500));
    expect(await run(ARGS, bin, 1200)).toMatchObject({ scanning: true, minutes: 0, pages: 2, explored: 1 });
    expect(await run(ARGS, bin, 20_000)).toEqual({ run: 'run_1', jobs: 3 });
    expect(starts(home)).toBe(1);
    expect(existsSync(scanFolder(home, ARGS)!)).toBe(false);
  });

  it('an answer nobody waited for is given to the next command', async () => {
    const bin = fakeCli(home, answerAfter(300));
    expect(await run(ARGS, bin, 0)).toMatchObject({ scanning: true });
    await new Promise((r) => setTimeout(r, 1500));
    expect(await run(ARGS, bin, 0)).toEqual({ run: 'run_1', jobs: 3 });
    expect(starts(home)).toBe(1);
  });

  it('other options: says a scan is running, and --fresh replaces it', async () => {
    const bin = fakeCli(home, answerAfter(8000));
    await run(ARGS, bin, 1000);
    expect(await run([...ARGS, '--samples', '2'], bin, 0)).toMatchObject({
      scanning: true,
      otherOptions: true,
    });
    expect(starts(home)).toBe(1);
    const quick = fakeCli(home, answerAfter(50, '{"run":"run_2"}'));
    expect(await run([...ARGS, '--samples', '2', '--fresh'], quick, 20_000)).toEqual({ run: 'run_2' });
    expect(starts(home)).toBe(2);
  });

  it('a scan that dies without an answer says so, and an error answer fails the command', async () => {
    await expect(run(ARGS, fakeCli(home, 'process.exit(3);'), 20_000)).rejects.toThrow('LMC-RUN-003');
    const refused = fakeCli(home, answerAfter(50, '{"ok":false,"code":"LMC-NAV-001"}'));
    expect(await run(ARGS, refused, 20_000)).toMatchObject({ ok: false, code: 'LMC-NAV-001' });
    expect(process.exitCode).toBe(1);
  });

  it('reads counts, never names, from the progress lines', () => {
    const lines = '[discover 1] ✓ /\n[explore] / (desktop)\n[explore] / (desktop)\n[explore] /a (mobile)\n';
    expect(progressOf(lines)).toEqual({ pages: 1, explored: 2 });
  });
});
