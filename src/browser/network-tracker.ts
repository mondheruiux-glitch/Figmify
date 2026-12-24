import type { Page, Request } from 'playwright';
import { sleep } from '../util.js';

const IGNORE =
  /(\/sockjs|\/socket\.io|event-stream|hot-update|__webpack_hmr|\/_next\/webpack-hmr|\/collect\?|\/beacon)/i;

/** Counts in-flight requests. Requests open longer than `longPollMs` are treated as long-polls and ignored. */
export class NetworkTracker {
  private readonly open = new Map<Request, number>();
  private lastChange = Date.now();

  constructor(
    page: Page,
    private readonly longPollMs = 5000,
  ) {
    page.on('request', (r) => {
      const t = r.resourceType();
      if (t === 'websocket' || t === 'eventsource' || t === 'manifest' || IGNORE.test(r.url())) return;
      this.open.set(r, Date.now());
      this.lastChange = Date.now();
    });
    const done = (r: Request) => {
      if (this.open.delete(r)) this.lastChange = Date.now();
    };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
  }

  inflight(): number {
    const now = Date.now();
    let n = 0;
    for (const started of this.open.values()) if (now - started < this.longPollMs) n++;
    return n;
  }

  /** How long the network has been idle (0 while requests are in flight). */
  idleMs(): number {
    return this.inflight() > 0 ? 0 : Date.now() - this.lastChange;
  }

  async quiet(quietMs: number, maxMs: number): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      if (this.inflight() === 0 && Date.now() - this.lastChange >= quietMs) return true;
      await sleep(25);
    }
    return false;
  }
}
