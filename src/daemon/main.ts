import { parseArgs } from 'node:util';
import { loadContract } from '../figma/contract.js';
import { paths } from '../paths.js';
import { startDaemon } from './server.js';

const { values } = parseArgs({ options: { home: { type: 'string' } }, strict: true });
const p = paths(values.home);
process.env.LMCAP_HOME = p.home;
const handle = await startDaemon({ socketPath: p.socket, dbPath: p.db, contract: loadContract() });
for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, () => void handle.close().then(() => process.exit(0)));
