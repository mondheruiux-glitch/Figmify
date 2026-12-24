import type { AnchorFact, Edge } from './types.js';

/** Aggregate anchors into route→route edges per page region. Off-site and self links are dropped. */
export function buildEdges(
  routes: Array<{ id: string; canonical: string; anchors?: AnchorFact[] | undefined }>,
  resolve: (href: string, base: string) => string | null,
): Edge[] {
  const byCanonical = new Map(routes.map((r) => [r.canonical, r.id]));
  const acc = new Map<string, Edge>();
  for (const r of routes) {
    for (const a of r.anchors ?? []) {
      const canonical = resolve(a.href, r.canonical);
      const to = canonical ? byCanonical.get(canonical) : undefined;
      if (!to || to === r.id) continue;
      const key = `${r.id}|${to}|${a.region}`;
      const e = acc.get(key);
      if (e) {
        e.n++;
        e.cta ||= a.cta;
        if (!e.trigger && a.text) e.trigger = a.text;
      } else
        acc.set(key, {
          from: r.id,
          to,
          region: a.region,
          cta: a.cta,
          n: 1,
          ...(a.text ? { trigger: a.text } : {}),
        });
    }
  }
  return [...acc.values()];
}

export function adjacency(edges: Edge[]): Map<string, Edge[]> {
  const adj = new Map<string, Edge[]>();
  for (const e of edges) {
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from)!.push(e);
  }
  return adj;
}

/** BFS. `maxLen` counts edges. Returns the route IDs from `from` to `to`, or null. */
export function shortestPath(
  adj: Map<string, Edge[]>,
  from: string,
  to: string,
  maxLen = 4,
): string[] | null {
  if (from === to) return [from];
  const prev = new Map<string, string>([[from, '']]);
  let frontier = [from];
  for (let d = 0; d < maxLen && frontier.length; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const e of adj.get(id) ?? []) {
        if (prev.has(e.to)) continue;
        prev.set(e.to, id);
        if (e.to === to) {
          const path = [to];
          for (let p = id; p; p = prev.get(p)!) path.unshift(p);
          return path;
        }
        next.push(e.to);
      }
    }
    frontier = next;
  }
  return null;
}
