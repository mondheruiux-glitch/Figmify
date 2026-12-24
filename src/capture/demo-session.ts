import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { AppError } from '../errors.js';

/** Made-up browser storage for a site that keeps its accounts in the browser. No server ever trusts it. */
export const DemoSessionSchema = z
  .object({ localStorage: z.record(z.string().min(1).max(100), z.unknown()) })
  .strict();

const metaFor = (authFile: string) => authFile.replace(/\.json$/, '.meta.json');

/** Writes the file `scan` already reads for saved logins. Never replaces a session the person saved themselves. */
export function writeDemoSession(authFile: string, url: string, input: unknown): { keys: number } {
  const parsed = DemoSessionSchema.safeParse(input);
  if (!parsed.success) throw new AppError('LMC-CFG-001', 'demo session: expected {"localStorage": {...}}');
  if (existsSync(authFile)) {
    const meta = existsSync(metaFor(authFile)) ? JSON.parse(readFileSync(metaFor(authFile), 'utf8')) : {};
    if (meta.demo !== true)
      throw new AppError('LMC-CFG-001', 'a saved login already exists for this site; it is kept');
  }
  const entries = Object.entries(parsed.data.localStorage).map(([name, value]) => ({
    name,
    value: typeof value === 'string' ? value : JSON.stringify(value),
  }));
  const state = { cookies: [], origins: [{ origin: new URL(url).origin, localStorage: entries }] };
  mkdirSync(dirname(authFile), { recursive: true, mode: 0o700 });
  writeFileSync(authFile, JSON.stringify(state), { mode: 0o600 });
  writeFileSync(metaFor(authFile), JSON.stringify({ demo: true }), { mode: 0o600 });
  chmodSync(authFile, 0o600);
  return { keys: entries.length };
}
