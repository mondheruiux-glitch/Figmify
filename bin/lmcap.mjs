#!/usr/bin/env node
// lmcap launcher. Plain JavaScript with no dependencies, so it runs before anything is installed.
// 1. checks Node and the OS, 2. picks the state folder, 3. installs and builds lmcap on first run, 4. runs the CLI.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function stop(message) {
  // The same shape as every lmcap error: one JSON line on stdout.
  process.stdout.write(JSON.stringify({ ok: false, code: 'LMC-CFG-005', message, retryable: false }) + '\n');
  process.exit(1);
}

const major = Number(process.versions.node.split('.')[0]);
if (major < 24)
  stop(`Node 24 or newer is needed (found ${process.versions.node}). Install it from nodejs.org.`);
if (process.platform === 'win32')
  stop('lmcap runs on macOS and Linux. On Windows, run Claude Code inside WSL.');

// State folder: an explicit LMCAP_HOME, else a .lmcap already in the working folder (earlier runs keep working),
// else one short, fixed folder in the home directory.
if (!process.env.LMCAP_HOME) {
  const local = resolve('.lmcap');
  process.env.LMCAP_HOME = existsSync(join(local, 'lmcap.db')) ? local : join(homedir(), '.lmcap');
}

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const stamp = join(root, '.lmcap-built');
const built = () => {
  try {
    return readFileSync(stamp, 'utf8').trim() === version && existsSync(join(root, 'dist', 'cli', 'bin.js'));
  } catch {
    return false;
  }
};

if (!built()) {
  process.stderr.write(
    `lmcap: first run, installing lmcap ${version} (a few minutes: packages, a build, and a browser of about 150 MB)...\n`,
  );
  const r = spawnSync(process.execPath, [join(root, 'scripts', 'bootstrap.mjs')], {
    stdio: ['ignore', 2, 2],
    env: process.env,
  });
  if (r.status !== 0 || !built())
    stop(
      `lmcap could not install itself (see ${join(process.env.LMCAP_HOME, 'logs', 'bootstrap.log')}). ` +
        'Check the network, then run the same command again.',
    );
}

// Run the CLI in this process: it reads process.argv and process.env.
await import(pathToFileURL(join(root, 'dist', 'cli', 'bin.js')).href);
