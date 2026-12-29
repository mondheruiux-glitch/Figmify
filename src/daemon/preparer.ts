import type { Page } from 'playwright';
import { NetworkTracker } from '../browser/network-tracker.js';
import { navigate } from '../capture/navigate.js';
import { makeReady, readyOptionsFor } from '../capture/ready.js';
import type { Viewport } from '../config/viewports.js';
import { installMocks, replaySteps } from '../interactions/replay.js';
import type { Runtime } from '../runtime.js';
import type { JobRow, RouteRow, Store } from '../store/db.js';
import { createLimiter } from '../util.js';

export interface PreparedPage {
  jobId: string;
  page: Page;
  tracker: NetworkTracker;
  preparedAt: number;
  finalUrl: string;
  title: string;
  warnings: string[];
  navMs: number;
  readyMs: number;
  /** The page's animations were stopped. */
  frozen: boolean;
}

export class Preparer {
  private readonly inflight = new Map<string, Promise<PreparedPage>>();
  private readonly limit: ReturnType<typeof createLimiter>;

  constructor(
    private readonly rt: Runtime,
    private readonly viewports: Map<string, Viewport>,
    concurrency: number,
    private readonly store?: Store,
  ) {
    this.limit = createLimiter(concurrency);
  }

  size(): number {
    return this.inflight.size;
  }

  prepare(job: JobRow, route: RouteRow): Promise<PreparedPage> {
    let p = this.inflight.get(job.id);
    if (!p) {
      p = this.limit(() => this.doPrepare(job, route));
      this.inflight.set(job.id, p);
      p.catch(() => {}); // the error is delivered to whoever takes it
    }
    return p;
  }

  take(jobId: string): Promise<PreparedPage> | undefined {
    const p = this.inflight.get(jobId);
    this.inflight.delete(jobId);
    return p;
  }

  /** Pages left too long can drift (timers, carousels): close them; they are prepared again on demand. */
  async evict(maxAgeMs = 5 * 60_000): Promise<void> {
    for (const [id, p] of this.inflight) {
      // Whatever has finished wins against the next turn of the event loop; a page still loading does not.
      const prepared = await Promise.race([
        p.catch(() => null),
        new Promise<undefined>((r) => setImmediate(() => r(undefined))),
      ]);
      if (prepared && Date.now() - prepared.preparedAt > maxAgeMs) {
        this.inflight.delete(id);
        await prepared.page.close().catch(() => {});
      }
    }
  }

  private async doPrepare(job: JobRow, route: RouteRow): Promise<PreparedPage> {
    const vp = this.viewports.get(job.viewportId);
    if (!vp) throw new Error(`unknown screen size ${job.viewportId}`);
    const state =
      job.stateKey && this.store ? this.store.getState(job.runId, job.routeId, job.stateKey) : null;
    // Sign-in views exist only for signed-out visitors.
    const anonymous = state?.source === 'anonymous';
    const page = await this.rt.pool.newPage(vp, 'capture', anonymous);
    const tracker = new NetworkTracker(page);
    try {
      if (state?.mocks.length) await installMocks(page, state.mocks);
      const nav = await navigate(page, route.fetchUrl, this.rt.scope, {
        timeoutMs: this.rt.config.run.navTimeoutMs,
        ...(this.rt.config.auth && !anonymous ? { auth: this.rt.config.auth } : {}),
      });
      const base = readyOptionsFor(this.rt.config, nav.finalUrl);
      // Stopping the animations can leave a page at the empty start of one: a page that was blank runs them.
      if (job.errorCode === 'LMC-CAP-007') base.freeze = false;
      const ready = await makeReady(
        page,
        tracker,
        state?.ready === 'dom' ? { ...base, networkMaxMs: 0, scrollForLazy: false } : base,
      );
      if (state?.steps.length)
        await replaySteps(page, state.steps, {
          scope: this.rt.scope,
          trusted: state.source === 'manifest',
        });
      return {
        jobId: job.id,
        page,
        tracker,
        preparedAt: Date.now(),
        finalUrl: nav.finalUrl,
        title: (await page.title()).slice(0, 60),
        warnings: ready.warnings,
        navMs: nav.ms,
        readyMs: ready.ms,
        frozen: base.freeze !== false,
      };
    } catch (e) {
      await page.close().catch(() => {});
      throw e;
    }
  }
}
