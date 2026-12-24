import { isAppError, toAppError } from '../errors.js';
import { log } from '../log.js';

/** One compact JSON line on stdout: this is what Claude reads. */
export function emit(obj: unknown): void {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

export function fail(err: unknown): never {
  const e = isAppError(err) ? err : toAppError(err, 'LMC-CFG-001');
  log('error', 'cli.fail', { code: e.code, message: e.message });
  emit({ ok: false, code: e.code, message: e.message, retryable: e.retryable });
  process.exit(e.code === 'LMC-CFG-002' || e.code === 'LMC-CFG-003' ? 2 : 1);
}

export function progress(line: string): void {
  if (process.stderr.isTTY || process.env.LMCAP_PROGRESS === '1') process.stderr.write(line + '\n');
}
