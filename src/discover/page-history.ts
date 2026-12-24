/**
 * Init script of the click probe's pages. Records where the page tries to go, in `window.__lmcapNav`.
 * Runs in the page: self-contained. It never changes what the page does: `pushState` and `replaceState`
 * still run (the app must render its new route), and `window.open` is answered with null.
 */
export function installHistoryHook(): void {
  const w = window as unknown as { __lmcapNav?: Array<{ kind: string; url: string }> };
  w.__lmcapNav = [];
  const note = (kind: string, url: unknown) => {
    try {
      w.__lmcapNav!.push({ kind, url: new URL(String(url ?? ''), location.href).href });
    } catch {
      /* not a URL */
    }
  };
  for (const kind of ['pushState', 'replaceState'] as const) {
    const orig = history[kind].bind(history);
    history[kind] = (data: unknown, unused: string, url?: string | URL | null) => {
      if (url !== undefined && url !== null) note(kind, url);
      return orig(data, unused, url);
    };
  }
  window.addEventListener('hashchange', (e) => note('hashchange', e.newURL));
  window.addEventListener('popstate', () => note('popstate', location.href));
  window.open = ((url?: string | URL) => {
    note('open', url);
    return null;
  }) as typeof window.open;
  // `location.assign` and `location.replace` cannot be wrapped in every browser; the document request
  // they cause is caught and aborted by the probe's route instead.
  for (const k of ['assign', 'replace'] as const) {
    try {
      const orig = location[k].bind(location);
      Object.defineProperty(location, k, {
        value: (url: string | URL) => {
          note(`location.${k}`, url);
          return orig(String(url));
        },
      });
    } catch {
      /* unforgeable here */
    }
  }
}
