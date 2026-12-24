import { daemonRequest } from '../../daemon/client.js';
import { isAppError } from '../../errors.js';
import { paths } from '../../paths.js';
import { emit } from '../output.js';

export async function daemon(argv: string[]): Promise<void> {
  const sub = argv[0];
  const p = paths();
  if (sub === 'stop') {
    try {
      emit(await daemonRequest(p.socket, '/shutdown', {}));
    } catch (e) {
      if (isAppError(e) && e.code === 'LMC-DMN-001') emit({ ok: true, stopped: false });
      else throw e;
    }
    return;
  }
  if (sub === 'status') {
    try {
      emit(await daemonRequest(p.socket, '/health'));
    } catch (e) {
      if (isAppError(e) && e.code === 'LMC-DMN-001') emit({ running: false });
      else throw e;
    }
    return;
  }
  throw new Error('usage: lmcap daemon <stop|status>');
}
