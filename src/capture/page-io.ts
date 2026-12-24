// Runs as an init script before any page script. Self-contained: no imports, no outer variables.
export function forceIntersectingInit(maxPageHeight: number): void {
  const Native = window.IntersectionObserver;
  if (!Native || (Native as unknown as { __lmcap?: boolean }).__lmcap) return;

  class LmcapIntersectionObserver {
    readonly root: Element | Document | null;
    readonly rootMargin: string;
    readonly thresholds: ReadonlyArray<number>;
    private readonly native: IntersectionObserver;
    private readonly forced = new Set<Element>();
    private readonly viewportRoot: boolean;

    constructor(
      private readonly callback: IntersectionObserverCallback,
      options: IntersectionObserverInit = {},
    ) {
      this.root = options.root ?? null;
      this.rootMargin = options.rootMargin ?? '0px';
      const t = options.threshold ?? 0;
      this.thresholds = Array.isArray(t) ? t : [t];
      this.viewportRoot = this.root === null || this.root === document;
      this.native = new Native((entries) => {
        const pass = entries.filter((e) => !this.forced.has(e.target));
        if (pass.length) callback(pass, this as unknown as IntersectionObserver);
      }, options);
    }

    observe(target: Element): void {
      this.native.observe(target);
      if (!this.viewportRoot) return;
      requestAnimationFrame(() => {
        if (!target.isConnected) return;
        const r = target.getBoundingClientRect();
        if (r.top + window.scrollY > maxPageHeight) return;
        this.forced.add(target);
        const entry = {
          target,
          isIntersecting: true,
          intersectionRatio: 1,
          boundingClientRect: r,
          intersectionRect: r,
          rootBounds: new DOMRect(0, 0, window.innerWidth, window.innerHeight),
          time: performance.now(),
        } as unknown as IntersectionObserverEntry;
        this.callback([entry], this as unknown as IntersectionObserver);
      });
    }
    unobserve(target: Element): void {
      this.forced.delete(target);
      this.native.unobserve(target);
    }
    disconnect(): void {
      this.forced.clear();
      this.native.disconnect();
    }
    takeRecords(): IntersectionObserverEntry[] {
      return this.native.takeRecords().filter((e) => !this.forced.has(e.target));
    }
  }
  (LmcapIntersectionObserver as unknown as { __lmcap: boolean }).__lmcap = true;
  window.IntersectionObserver = LmcapIntersectionObserver as unknown as typeof IntersectionObserver;
}
