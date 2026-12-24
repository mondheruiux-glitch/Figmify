/** Runs in the page: resolves when no DOM mutation happened for quietMs, or at maxMs. */
export function waitDomSettled(o: { quietMs: number; maxMs: number }): Promise<'settled' | 'timeout'> {
  return new Promise((resolve) => {
    const start = performance.now();
    let last = start;
    const mo = new MutationObserver(() => (last = performance.now()));
    mo.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    const tick = () => {
      const now = performance.now();
      if (now - last >= o.quietMs || now - start >= o.maxMs) {
        mo.disconnect();
        resolve(now - last >= o.quietMs ? 'settled' : 'timeout');
      } else setTimeout(tick, 50);
    };
    setTimeout(tick, 50);
  });
}
