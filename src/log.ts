import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SECRET_KEY =
  /^(cookie|set-cookie|authorization|proxy-authorization|password|passwd|token|access_token|refresh_token|id_token|session|sessionid|secret|api[-_]?key|x-api-key)$/i;
const SECRET_PARAM =
  /([?&#](?:token|access_token|refresh_token|id_token|code|state|session|sid|sig|signature|key|apikey|api_key|auth|password)=)[^&#\s"']+/gi;

export function redactUrl(url: string): string {
  return url.replace(SECRET_PARAM, '$1[redacted]');
}

export function redact(value: unknown): unknown {
  if (typeof value === 'string') return redactUrl(value);
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY.test(k) ? '[redacted]' : redact(v);
    return out;
  }
  return value;
}

type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export function log(level: Level, event: string, data?: Record<string, unknown>): void {
  const min = (process.env.LMCAP_LOG_LEVEL as Level | undefined) ?? 'info';
  if (ORDER[level] < ORDER[min]) return;
  const line = JSON.stringify({
    at: new Date().toISOString(),
    level,
    event,
    ...(redact(data ?? {}) as object),
  });
  const dir = join(process.env.LMCAP_HOME ?? '.lmcap', 'logs');
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, `${new Date().toISOString().slice(0, 10)}.jsonl`), line + '\n');
  } catch {
    /* logging must never break a capture */
  }
  if (process.stderr.isTTY && ORDER[level] >= ORDER.warn) process.stderr.write(line + '\n');
}
