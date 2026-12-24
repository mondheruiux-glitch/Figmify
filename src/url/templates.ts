const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function segment(s: string): string {
  if (/^\d+$/.test(s)) return ':num';
  if (UUID.test(s)) return ':uuid';
  if (/^[0-9a-f]{12,}$/i.test(s)) return ':hash';
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(s)) return ':date';
  if (s.split('-').length >= 5 || s.length > 40) return ':slug';
  return s;
}

export function templateOf(url: string): string {
  const u = new URL(url);
  // A kept hash route (`#explore/films`, `#/a`) adds its own segments, marked with '#' so `/a` and `#a` differ.
  const hashSegs = u.hash
    .replace(/^#!?\/?/, '')
    .split('/')
    .filter(Boolean)
    .map(segment);
  if (hashSegs.length) hashSegs[0] = `#${hashSegs[0]}`;
  const path = '/' + [...u.pathname.split('/').filter(Boolean).map(segment), ...hashSegs].join('/');
  const keys = [...new Set([...u.searchParams.keys()])].sort();
  return keys.length ? `${path}?${keys.join('&')}` : path;
}

/** Second pass: a parent with ≥ fanout distinct literal children is a collection; its children share one template. */
export function assignTemplates(urls: string[], fanout: number): Map<string, string> {
  const base = new Map(urls.map((u) => [u, templateOf(u)] as const));
  const children = new Map<string, Set<string>>();
  for (const t of base.values()) {
    const path = t.split('?')[0]!;
    const i = path.lastIndexOf('/');
    const parent = path.slice(0, i);
    const last = path.slice(i + 1);
    if (!parent || last.startsWith(':') || !last) continue; // top-level pages never collapse
    if (!children.has(parent)) children.set(parent, new Set());
    children.get(parent)!.add(last);
  }
  const out = new Map<string, string>();
  for (const [u, t] of base) {
    const [path, query] = t.split('?') as [string, string | undefined];
    const i = path.lastIndexOf('/');
    const parent = path.slice(0, i);
    const collapsed = parent && (children.get(parent)?.size ?? 0) >= fanout ? `${parent}/:item` : path;
    out.set(u, query ? `${collapsed}?${query}` : collapsed);
  }
  return out;
}
