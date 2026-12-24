import { accessSync, constants, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { loadContract } from '../../figma/contract.js';
import { paths } from '../../paths.js';
import { pkgPath } from '../../root.js';
import { emit } from '../output.js';

/** Unix sockets hold about 104 bytes of path on macOS (108 on Linux); stay under both. */
export const MAX_SOCKET_PATH = 100;

export function runtimeCheck(): string {
  try {
    const version = (JSON.parse(readFileSync(pkgPath('package.json'), 'utf8')) as { version: string })
      .version;
    const stampFile = pkgPath('.lmcap-built');
    if (!existsSync(stampFile)) return `ok ${version} (development checkout)`;
    const stamp = readFileSync(stampFile, 'utf8').trim();
    return stamp === version
      ? `ok ${version}`
      : `fail: installed ${stamp}, expected ${version}; delete ${stampFile} and run lmcap again`;
  } catch (e) {
    return `fail: ${String(e).slice(0, 80)}`;
  }
}

export function homeCheck(home: string, socket: string): string {
  if (socket.length > MAX_SOCKET_PATH)
    return `fail: ${socket.length}-character socket path; set LMCAP_HOME to a shorter folder (for example ~/.lmcap)`;
  try {
    mkdirSync(home, { recursive: true });
    accessSync(home, constants.W_OK);
    return `ok ${home}`;
  } catch {
    return `fail: ${home} is not writable; set LMCAP_HOME to a folder you can write to`;
  }
}

export async function doctor(): Promise<void> {
  const checks: Record<string, string> = {};
  const [major] = process.versions.node.split('.').map(Number);
  checks.node =
    (major ?? 0) >= 24 ? `ok ${process.versions.node}` : `fail: need Node 24+, have ${process.versions.node}`;
  checks.runtime = runtimeCheck();
  try {
    const b = await chromium.launch();
    await b.close();
    checks.chromium = 'ok';
  } catch (e) {
    const msg = String(e);
    const libs = /shared librar|install-deps|libnss|libgbm/i.test(msg);
    checks.chromium = libs
      ? `fail: system libraries are missing; run "node ${pkgPath('node_modules/playwright/cli.js')} install-deps chromium" (needs sudo)`
      : `fail: run "node ${pkgPath('node_modules/playwright/cli.js')} install chromium" (${msg.slice(0, 80)})`;
  }
  try {
    const c = loadContract();
    checks.contract = `ok recorded ${c.recordedAt}, strategy ${c.strategy}`;
  } catch (e) {
    checks.contract = `fail: ${(e as Error).message}`;
  }
  const p = paths();
  checks.home = homeCheck(p.home, p.socket);
  emit({ ok: Object.values(checks).every((v) => v.startsWith('ok')), checks });
}
