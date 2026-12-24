import { connect } from 'node:net';

/**
 * True when a process is listening on the socket. A connect succeeds even while the daemon's event loop is
 * busy (the kernel accepts it), so this tells a busy daemon apart from a dead one; an HTTP health check cannot.
 */
export function socketLive(socketPath: string, timeoutMs = 1000): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect(socketPath);
    const done = (ok: boolean) => {
      s.destroy();
      resolve(ok);
    };
    s.setTimeout(timeoutMs, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
