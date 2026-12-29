// First-run install of lmcap, run by bin/lmcap.mjs. Idempotent. Progress goes to stderr, details to the bootstrap log.
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const pnpmVersion = /^pnpm@(\d+\.\d+\.\d+)/.exec(pkg.packageManager ?? '')?.[1] ?? '9.15.0';
const home = process.env.LMCAP_HOME ?? join(homedir(), '.lmcap');
const logFile = join(home, 'logs', 'bootstrap.log');
const stamp = join(root, '.lmcap-built');
const lock = join(root, '.lmcap-bootstrap.lock');
mkdirSync(join(home, 'logs'), { recursive: true });

const say = (line) => process.stderr.write(`lmcap: ${line}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The same rule as the launcher: a stamp without a build (a stamp copied or committed by mistake) is not an install.
const builtOk = () =>
  existsSync(stamp) &&
  readFileSync(stamp, 'utf8').trim() === pkg.version &&
  existsSync(join(root, 'dist', 'cli', 'bin.js'));

function ownerGone() {
  const pid = existsSync(join(lock, 'pid')) ? Number(readFileSync(join(lock, 'pid'), 'utf8')) : 0;
  if (!pid) return false; // taken this moment, or by an older version
  try {
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return e.code === 'ESRCH';
  }
}

// One bootstrap at a time (two Claude sessions can start together): mkdir is atomic.
async function takeLock() {
  for (let i = 0; i < 600; i++) {
    try {
      mkdirSync(lock);
      writeFileSync(join(lock, 'pid'), String(process.pid));
      return true;
    } catch {
      if (builtOk()) return false;
      try {
        // An install that was stopped leaves its lock behind: do not wait for a process that is gone.
        if (Date.now() - statSync(lock).mtimeMs > 15 * 60_000 || ownerGone()) {
          rmSync(lock, { recursive: true, force: true });
          continue;
        }
      } catch {
        /* the other run just finished */
      }
      if (i === 0) say('another lmcap install is running, waiting for it...');
      await sleep(1000);
    }
  }
  throw new Error('timed out waiting for another lmcap install');
}

function step(n, total, label, command, args) {
  say(`[${n}/${total}] ${label}...`);
  appendFileSync(logFile, `\n$ ${command} ${args.join(' ')}\n`);
  const env = { ...process.env, CI: '1' };
  delete env.NODE_ENV;
  delete env.npm_config_production;
  const t0 = Date.now();
  // A stuck download or apt run must end in a message, not hang the first /lmcap forever.
  const r = spawnSync(command, args, {
    cwd: root,
    env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 20 * 60_000,
  });
  const secs = Math.round((Date.now() - t0) / 1000);
  appendFileSync(logFile, `${r.stdout ?? ''}${r.stderr ?? ''}\nexit ${r.status} after ${secs}s\n`);
  if (r.error) say(`"${label}" did not finish: ${r.error.message}`);
  else say(`    done in ${secs}s`);
  if (r.status !== 0) {
    const tail = `${r.stderr ?? ''}${r.stdout ?? ''}`.trim().split('\n').slice(-4).join(' | ').slice(0, 400);
    say(`FAILED at "${label}": ${tail}`);
    process.exit(1);
  }
}

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
if (await takeLock()) {
  try {
    if (!builtOk()) {
      writeFileSync(logFile, `lmcap ${pkg.version} bootstrap ${new Date().toISOString()}\n`);
      // A pinned pnpm through npx: no corepack (Node 25 and later do not ship it), no global install.
      const pnpm = [npx, ['--yes', `pnpm@${pnpmVersion}`]];
      step(1, 3, 'installing packages', pnpm[0], [
        ...pnpm[1],
        'install',
        '--frozen-lockfile',
        '--prod=false',
      ]);
      step(2, 3, 'building lmcap', pnpm[0], [...pnpm[1], 'run', 'build']);
      // Chromium for page capture. As root on Linux the system libraries come too; otherwise `doctor` names the fix.
      const withDeps = process.platform === 'linux' && process.getuid?.() === 0 ? ['--with-deps'] : [];
      step(3, 3, 'installing the browser (Chromium)', process.execPath, [
        join(root, 'node_modules', 'playwright', 'cli.js'),
        'install',
        'chromium',
        ...withDeps,
      ]);
      writeFileSync(stamp, `${pkg.version}\n`); // last, so a failed install runs again next time
      say('ready.');
    }
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
