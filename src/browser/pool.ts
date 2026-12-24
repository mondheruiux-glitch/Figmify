import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { installHandsOff } from '../capture/page-hands-off.js';
import { forceIntersectingInit } from '../capture/page-io.js';
import type { Viewport } from '../config/viewports.js';
import { installGuards, type GuardOptions, type PageMode } from './guards.js';

export type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

export interface ContextInstaller {
  install(ctx: BrowserContext, vp: Viewport): Promise<void>;
}
export interface PoolOptions {
  headed: boolean;
  navTimeoutMs: number;
  actionTimeoutMs: number;
  guard: GuardOptions;
  storageStatePath?: string;
  assetCache?: ContextInstaller;
  forceIntersecting?: { maxPageHeight: number };
}

export class BrowserPool {
  private browser: Browser | undefined;
  private starting: Promise<Browser> | undefined;
  private readonly contexts = new Map<string, Promise<BrowserContext>>();

  constructor(private readonly o: PoolOptions) {}

  async start(): Promise<Browser> {
    if (this.browser) return this.browser;
    this.starting ??= chromium.launch({
      headless: !this.o.headed,
      args: [
        '--hide-scrollbars',
        '--disable-dev-shm-usage',
        '--font-render-hinting=none',
        '--disable-features=Translate,MediaRouter',
      ],
    });
    this.browser = await this.starting;
    return this.browser;
  }

  /** `anonymous`: without the saved session, for screens that only signed-out visitors see. */
  context(vp: Viewport, mode: PageMode, anonymous = false): Promise<BrowserContext> {
    const signedOut = anonymous && Boolean(this.o.storageStatePath);
    const key = `${mode}:${vp.id}${signedOut ? ':anonymous' : ''}`;
    let ctx = this.contexts.get(key);
    if (!ctx) {
      ctx = this.createContext(vp, mode, signedOut);
      this.contexts.set(key, ctx);
      ctx.catch(() => this.contexts.delete(key));
    }
    return ctx;
  }

  /** What the run's own context holds now (cookies, localStorage): the saved login or demo session, plus anything visited since. */
  async storageSnapshot(vp: Viewport, mode: PageMode = 'discover'): Promise<StorageState> {
    return (await this.context(vp, mode)).storageState();
  }

  /**
   * A browser context of its own, seeded from `storage`, with the same guards. Closing it throws away
   * whatever a click changed in the browser (localStorage, cookies): nothing reaches the run's contexts.
   * The caller closes it.
   */
  async throwawayContext(vp: Viewport, mode: PageMode, storage?: StorageState): Promise<BrowserContext> {
    return this.createContext(vp, mode, false, storage ?? { cookies: [], origins: [] });
  }

  private async createContext(
    vp: Viewport,
    mode: PageMode,
    signedOut: boolean,
    storage?: StorageState,
  ): Promise<BrowserContext> {
    const browser = await this.start();
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      screen: { width: vp.width, height: vp.height },
      deviceScaleFactor: vp.deviceScaleFactor,
      isMobile: vp.isMobile,
      hasTouch: vp.hasTouch,
      ...(vp.userAgent ? { userAgent: vp.userAgent } : {}),
      bypassCSP: true, // LayerMap's own script must run on any site; affects only this throwaway tab
      serviceWorkers: 'block', // service workers bypass routing and serve stale pages
      reducedMotion: 'reduce',
      colorScheme: 'light',
      locale: 'en-US',
      timezoneId: 'UTC',
      ...(storage
        ? { storageState: storage }
        : this.o.storageStatePath && !signedOut
          ? { storageState: this.o.storageStatePath }
          : {}),
    });
    // esbuild/tsx may wrap functions with __name(); define it so page.evaluate(fn) never throws.
    await ctx.addInitScript({ content: 'globalThis.__name ??= (f) => f;' });
    await ctx.addInitScript({ content: `(${installHandsOff.toString()})();` });
    if (mode === 'capture' && this.o.forceIntersecting) {
      await ctx.addInitScript({
        content: `(${forceIntersectingInit.toString()})(${this.o.forceIntersecting.maxPageHeight});`,
      });
    }
    // Route handlers run last-registered-first: register the cache before the guards so guards decide first.
    if (mode === 'capture' && this.o.assetCache) await this.o.assetCache.install(ctx, vp);
    await installGuards(ctx, { ...this.o.guard, mode });
    ctx.setDefaultNavigationTimeout(this.o.navTimeoutMs);
    ctx.setDefaultTimeout(this.o.actionTimeoutMs);
    return ctx;
  }

  async newPage(vp: Viewport, mode: PageMode, anonymous = false): Promise<Page> {
    return (await this.context(vp, mode, anonymous)).newPage();
  }

  async close(): Promise<void> {
    for (const c of this.contexts.values()) await (await c.catch(() => undefined))?.close().catch(() => {});
    this.contexts.clear();
    await this.browser?.close().catch(() => {});
    this.browser = undefined;
    this.starting = undefined;
  }
}
