import type { Store } from '../store/db.js';
import { normalizeUrl } from '../url/normalize.js';
import { buildEdges } from './graph.js';
import type { AnchorFact, PageSignals } from './types.js';

/** After discovery: store the link graph and per-route role signals. Header/nav order is kept for areas. */
export function persistStructureFacts(
  store: Store,
  runId: string,
  routes: Array<{ canonical: string; anchors?: AnchorFact[]; signals?: PageSignals }>,
  hashRouting: boolean | 'auto',
): { edges: number } {
  const idOf = new Map(store.listRoutes(runId).map((r) => [r.canonical, r.id]));
  const resolve = (href: string, base: string) =>
    normalizeUrl(href, base, { hashRouting })?.canonical ?? null;
  const withAnchors = routes
    .filter((r) => idOf.has(r.canonical))
    .map((r) => ({ id: idOf.get(r.canonical)!, canonical: r.canonical, anchors: r.anchors }));
  const edges = buildEdges(withAnchors, resolve);
  store.addLinks(runId, edges);
  for (const r of routes) {
    const id = idOf.get(r.canonical);
    if (!id || !r.signals) continue;
    const navOrder = [
      ...new Set(
        (r.anchors ?? [])
          .filter((a) => a.region === 'nav' || a.region === 'header')
          .map((a) => idOf.get(resolve(a.href, r.canonical) ?? ''))
          .filter((x): x is string => !!x && x !== id),
      ),
    ].slice(0, 20);
    store.setRouteFacts(runId, id, { signals: r.signals, navOrder });
  }
  return { edges: edges.length };
}
