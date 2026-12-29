import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const LAUNCHER = join(process.cwd(), 'bin', 'lmcap.mjs');

/** A fake installed package: the real launcher, a fake CLI that prints what it received, a fake bootstrap. */
function fakePackage(root: string, opts: { stamp: string | null }) {
  mkdirSync(join(root, 'bin'), { recursive: true });
  mkdirSync(join(root, 'dist', 'cli'), { recursive: true });
  mkdirSync(join(root, 'scripts'), { recursive: true });
  cpSync(LAUNCHER, join(root, 'bin', 'lmcap.mjs'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'x', version: '9.9.9', type: 'module' }));
  writeFileSync(
    join(root, 'dist', 'cli', 'bin.js'),
    `process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), home: process.env.LMCAP_HOME, cwd: process.cwd() }) + '\\n');\n`,
  );
  writeFileSync(
    join(root, 'scripts', 'bootstrap.mjs'),
    `import { writeFileSync } from 'node:fs';\nwriteFileSync(new URL('../.lmcap-built', import.meta.url), '9.9.9\\n');\nprocess.stderr.write('fake bootstrap\\n');\n`,
  );
  if (opts.stamp !== null) writeFileSync(join(root, '.lmcap-built'), opts.stamp);
}

describe('launcher', () => {
  let base = '';
  let pkg = '';
  let work = '';
  let home = '';
  beforeEach(() => {
    // The real path: on macOS the temp folder is reached through a link (/var is /private/var).
    base = realpathSync(mkdtempSync(join(tmpdir(), 'lmcap-launch-')));
    pkg = join(base, 'pkg');
    work = join(base, 'work');
    home = join(base, 'home');
    mkdirSync(work);
    mkdirSync(home);
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  const run = (args: string[], env: Record<string, string | undefined> = {}) =>
    spawnSync(process.execPath, [join(pkg, 'bin', 'lmcap.mjs'), ...args], {
      cwd: work,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: home, ...env },
    });

  it('passes arguments through and runs from the working folder', () => {
    fakePackage(pkg, { stamp: '9.9.9\n' });
    const r = run(['scan', '--url', 'https://x.test']);
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout) as { argv: string[]; cwd: string };
    expect(out.argv).toEqual(['scan', '--url', 'https://x.test']);
    expect(out.cwd).toBe(work);
    expect(r.stderr).not.toContain('fake bootstrap');
  });

  it('state folder: explicit LMCAP_HOME wins', () => {
    fakePackage(pkg, { stamp: '9.9.9\n' });
    const explicit = join(base, 'explicit');
    const out = JSON.parse(run(['doctor'], { LMCAP_HOME: explicit }).stdout) as { home: string };
    expect(out.home).toBe(explicit);
  });

  it('state folder: a .lmcap with a database in the working folder keeps working', () => {
    fakePackage(pkg, { stamp: '9.9.9\n' });
    mkdirSync(join(work, '.lmcap'));
    writeFileSync(join(work, '.lmcap', 'lmcap.db'), '');
    const out = JSON.parse(run(['doctor']).stdout) as { home: string };
    expect(out.home).toBe(join(work, '.lmcap'));
  });

  it('state folder: otherwise ~/.lmcap, not a folder in the project', () => {
    fakePackage(pkg, { stamp: '9.9.9\n' });
    const out = JSON.parse(run(['doctor']).stdout) as { home: string };
    expect(out.home).toBe(join(home, '.lmcap'));
    expect(existsSync(join(work, '.lmcap'))).toBe(false);
  });

  it('first run installs once, then not again', () => {
    fakePackage(pkg, { stamp: null });
    const first = run(['doctor']);
    expect(first.status).toBe(0);
    expect(first.stderr).toContain('first run');
    expect(first.stderr).toContain('fake bootstrap');
    expect(readFileSync(join(pkg, '.lmcap-built'), 'utf8').trim()).toBe('9.9.9');
    const second = run(['doctor']);
    expect(second.stderr).not.toContain('fake bootstrap');
  });

  it('a stamp from another version installs again', () => {
    fakePackage(pkg, { stamp: '1.0.0\n' });
    expect(run(['doctor']).stderr).toContain('fake bootstrap');
  });

  it('the real bootstrap installs again when the stamp is there but the build is not', () => {
    fakePackage(pkg, { stamp: '9.9.9\n' });
    const cli = readFileSync(join(pkg, 'dist', 'cli', 'bin.js'), 'utf8');
    rmSync(join(pkg, 'dist'), { recursive: true });
    cpSync(join(process.cwd(), 'scripts', 'bootstrap.mjs'), join(pkg, 'scripts', 'bootstrap.mjs'));
    // Stand-ins for the package manager (its "build" writes the CLI) and Playwright's installer.
    const fakeBin = join(base, 'fakebin');
    mkdirSync(fakeBin);
    writeFileSync(join(base, 'cli.js'), cli);
    writeFileSync(
      join(fakeBin, 'npx'),
      `#!/bin/sh\ncase "$*" in *"run build"*) mkdir -p dist/cli && cp "${join(base, 'cli.js')}" dist/cli/bin.js;; esac\n`,
      { mode: 0o755 },
    );
    mkdirSync(join(pkg, 'node_modules', 'playwright'), { recursive: true });
    writeFileSync(join(pkg, 'node_modules', 'playwright', 'cli.js'), '');
    // An install that was stopped left its lock behind: it is not waited for.
    mkdirSync(join(pkg, '.lmcap-bootstrap.lock'));
    writeFileSync(join(pkg, '.lmcap-bootstrap.lock', 'pid'), String(2 ** 22 + 1));
    const r = run(['doctor'], { PATH: `${fakeBin}:${process.env.PATH}` });
    expect(r.stderr).toContain('ready.');
    expect(r.status).toBe(0);
  });

  it('a failed install is one JSON line with LMC-CFG-005', () => {
    fakePackage(pkg, { stamp: null });
    writeFileSync(join(pkg, 'scripts', 'bootstrap.mjs'), 'process.exit(1);\n');
    const r = run(['doctor']);
    expect(r.status).toBe(1);
    const out = JSON.parse(r.stdout.trim()) as { ok: boolean; code: string; message: string };
    expect(out).toMatchObject({ ok: false, code: 'LMC-CFG-005' });
    expect(out.message).toContain('bootstrap.log');
  });

  it('the shipped launcher is executable text and has no imports outside node:', () => {
    const src = readFileSync(LAUNCHER, 'utf8');
    for (const m of src.matchAll(/from '([^']+)'/g)) expect(m[1]).toMatch(/^node:/);
    expect(execFileSync('node', ['--check', LAUNCHER]).length).toBe(0);
  });
});
