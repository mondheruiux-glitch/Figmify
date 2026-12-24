import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { writeDemoSession } from '../../capture/demo-session.js';
import { authFileFor } from '../../capture/session.js';
import { daemonRequest } from '../../daemon/client.js';
import { paths } from '../../paths.js';
import { emit } from '../output.js';

export async function demoSession(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { url: { type: 'string' }, file: { type: 'string' } },
    strict: true,
  });
  if (!values.url || !values.file) throw new Error('usage: lmcap demo-session --url U --file seed.json');
  const p = paths();
  const res = writeDemoSession(
    authFileFor(p, values.url),
    values.url,
    JSON.parse(readFileSync(values.file, 'utf8')),
  );
  await daemonRequest(p.socket, '/reset', {}).catch(() => undefined);
  emit({ saved: true, keys: res.keys });
}
