import { spawn } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '../errors.js';
import type { Paths } from '../paths.js';
import { sleep } from '../util.js';
import { BUILD_ID } from './build.js';
import { socketLive } from './probe.js';

export function daemonRequest<T = unknown>(
  socketPath: string,
  path: string,
  body?: unknown,
  timeoutMs = 10 * 60_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath,
        path,
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json' },
        timeout: timeoutMs,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data || '{}');
            if ((res.statusCode ?? 500) >= 400)
              reject(new AppError('LMC-DMN-001', parsed.message ?? `HTTP ${res.statusCode}`));
            else resolve(parsed as T);
          } catch (e) {
            reject(new AppError('LMC-DMN-001', String(e)));
          }
        });
      },
    );
    req.on('error', (e) => reject(new AppError('LMC-DMN-001', e.message)));
    req.on('timeout', () => req.destroy(new Error('daemon timeout')));
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

interface Health {
  version?: string;
  active?: number;
}

/**
 * After an update, a daemon still running the old code is asked to stop, unless it is working.
 * Returns true when it is gone.
 */
export async function replaceStale(socketPath: string, health: Health, mine = BUILD_ID): Promise<boolean> {
  if (health.version === mine || (health.active ?? 0) > 0) return false;
  await daemonRequest(socketPath, '/shutdown', {}).catch(() => undefined);
  for (let i = 0; i < 100 && (await socketLive(socketPath)); i++) await sleep(100);
  return !(await socketLive(socketPath));
}

export async function ensureDaemon(p: Paths): Promise<void> {
  try {
    const health = await daemonRequest<Health>(p.socket, '/health', undefined, 2000);
    if (!(await replaceStale(p.socket, health))) return;
  } catch {
    /* busy or not running */
  }
  // A daemon in the middle of a capture answers /health late. It is alive: wait for it. Starting a second
  // daemon would delete its socket and strand the capture it is running.
  if (await socketLive(p.socket)) {
    for (let i = 0; i < 90; i++) {
      try {
        await daemonRequest(p.socket, '/health', undefined, 2000);
        return;
      } catch {
        await sleep(1000);
      }
    }
    throw new AppError('LMC-DMN-001', 'the daemon is busy and did not answer in 3 minutes');
  }
  mkdirSync(p.logs, { recursive: true });
  const out = openSync(join(p.logs, 'daemon.out'), 'a');
  const main = fileURLToPath(new URL('./main.js', import.meta.url));
  const child = spawn(process.execPath, [main, '--home', p.home], {
    detached: true,
    stdio: ['ignore', out, out],
    env: process.env,
  });
  child.unref();
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    try {
      await daemonRequest(p.socket, '/health', undefined, 1000);
      return;
    } catch {
      /* not yet */
    }
  }
  throw new AppError('LMC-DMN-001', `see ${join(p.logs, 'daemon.out')}`);
}
