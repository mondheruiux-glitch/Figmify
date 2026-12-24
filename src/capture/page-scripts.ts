export function finishAnimations(): number {
  let n = 0;
  for (const a of document.getAnimations()) {
    try {
      a.finish();
    } catch {
      a.pause(); // infinite animations cannot finish; freeze them where they are
    }
    n++;
  }
  return n;
}

export function fontsReady(maxMs: number): Promise<string> {
  return Promise.race([
    document.fonts.ready.then(() => 'ok'),
    new Promise<string>((r) => setTimeout(() => r('timeout'), maxMs)),
  ]);
}

export async function lazyScroll(o: { maxHeight: number; pauseMs: number }): Promise<number> {
  document
    .querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]')
    .forEach((el) => el.setAttribute('loading', 'eager'));
  const se = document.scrollingElement ?? document.documentElement;
  const step = Math.max(200, Math.floor(innerHeight * 0.9));
  for (let y = 0; y < Math.min(se.scrollHeight, o.maxHeight); y += step) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, o.pauseMs));
  }
  window.scrollTo(0, 0);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return se.scrollHeight;
}

export function imagesDecoded(maxMs: number): Promise<number> {
  const pending = Array.from(document.images)
    .filter((i) => !i.complete || i.naturalWidth === 0)
    .map((i) => i.decode().catch(() => undefined));
  return Promise.race([
    Promise.all(pending).then(() => pending.length),
    new Promise<number>((r) => setTimeout(() => r(-1), maxMs)),
  ]);
}

export function layoutStable(o: { quietMs: number; maxMs: number }): Promise<'stable' | 'timeout'> {
  return new Promise((resolve) => {
    const start = performance.now();
    let last = start;
    let lastH = document.documentElement.scrollHeight;
    let po: PerformanceObserver | undefined;
    try {
      po = new PerformanceObserver((list) => {
        if (list.getEntries().length) last = performance.now();
      });
      po.observe({ type: 'layout-shift', buffered: false });
    } catch {
      /* not supported */
    }
    const tick = () => {
      const h = document.documentElement.scrollHeight;
      if (h !== lastH) {
        lastH = h;
        last = performance.now();
      }
      const now = performance.now();
      if (now - last >= o.quietMs || now - start >= o.maxMs) {
        po?.disconnect();
        resolve(now - start >= o.maxMs && now - last < o.quietMs ? 'timeout' : 'stable');
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export function maskSelectorsInPage(selectors: string[]): number {
  const mask = (s: string) =>
    s
      .replace(/[A-Z]/g, 'X')
      .replace(/[a-z]/g, 'x')
      .replace(/[0-9]/g, '0')
      .replace(/[^\sXx0.,:;@\-_/()+#'"!?&]/gu, 'x');
  let n = 0;
  for (const sel of selectors) {
    let els: Element[] = [];
    try {
      els = Array.from(document.querySelectorAll(sel));
    } catch {
      continue;
    }
    for (const el of els) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        if (t.nodeValue?.trim()) {
          t.nodeValue = mask(t.nodeValue);
          n++;
        }
      }
      const fields = [el, ...Array.from(el.querySelectorAll('input, textarea'))];
      for (const f of fields)
        if (f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement) f.value = mask(f.value);
    }
  }
  return n;
}

export async function settle(): Promise<void> {
  for (const a of document.getAnimations()) {
    try {
      a.finish();
    } catch {
      a.pause();
    }
  }
  document.querySelectorAll('video').forEach((v) => v.pause());
  (document.activeElement as HTMLElement | null)?.blur?.();
  window.scrollTo(0, 0);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}

export async function settleUnfrozen(): Promise<void> {
  document.querySelectorAll('video').forEach((v) => v.pause());
  (document.activeElement as HTMLElement | null)?.blur?.();
  window.scrollTo(0, 0);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}

export function eagerImages(): number {
  const els = document.querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]');
  els.forEach((el) => el.setAttribute('loading', 'eager'));
  return els.length;
}
