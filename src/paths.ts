import { join, resolve } from 'node:path';

export interface Paths {
  home: string;
  db: string;
  socket: string;
  logs: string;
  profile: string;
  auth: string;
  cache: string;
  /** Scripts waiting to be sent to Figma, one folder per run (see src/relay). */
  relay: string;
}

export function paths(home = process.env.LMCAP_HOME ?? '.lmcap'): Paths {
  const h = resolve(home);
  return {
    home: h,
    db: join(h, 'lmcap.db'),
    socket: join(h, 'daemon.sock'),
    logs: join(h, 'logs'),
    profile: join(h, 'profile'),
    auth: join(h, 'auth'),
    cache: join(h, 'cache'),
    relay: join(h, 'relay'),
  };
}
