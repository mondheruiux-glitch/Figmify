import type { Area, Role, RouteInfo } from './types.js';

const ROLE_AREAS: Array<{ name: string; roles: Role[] }> = [
  { name: 'Account', roles: ['auth', 'account', 'dashboard', 'settings'] },
  { name: 'Checkout', roles: ['cart', 'checkout'] },
  { name: 'Docs', roles: ['docs'] },
  { name: 'Support', roles: ['contact'] },
  { name: 'Company', roles: ['about'] },
  { name: 'Legal', roles: ['legal'] },
  { name: 'System', roles: ['error', 'search'] },
];
const OTHER = 'Other pages';

const titleCase = (s: string) => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** "Pricing | Shop" → "Pricing"; no title → last path segment; "/" → "Home". At most 40 chars. */
export function displayName(title: string, path: string): string {
  const t = title
    .split(/\s+[|–—-]\s+/)[0]
    ?.replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim();
  if (t) return t.slice(0, 40);
  const last = path.split('/').filter(Boolean).at(-1);
  if (!last) return 'Home';
  let seg = last;
  try {
    seg = decodeURIComponent(last);
  } catch {
    /* keep raw */
  }
  return titleCase(seg).slice(0, 40);
}

const firstSegment = (path: string) => path.split('/').filter(Boolean)[0] ?? '';
const inRoleArea = (role: Role | undefined) => !!role && ROLE_AREAS.some((g) => g.roles.includes(role));

/**
 * Areas in the order a visitor meets them: Home, the site's own header navigation (a nav target owns
 * its first path segment), role groups (account, checkout, legal…), remaining path segments, then the rest.
 */
export function buildAreas(
  routes: RouteInfo[],
  roles: Map<string, Role>,
  startId: string,
  navOrder: string[],
  maxAreas = 9,
): Area[] {
  const byId = new Map(routes.map((r) => [r.id, r]));
  const placed = new Set<string>();
  const areas: Array<{ name: string; routes: string[] }> = [];
  const add = (name: string, ids: string[]) => {
    const fresh = [...new Set(ids)].filter((id) => byId.has(id) && !placed.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => placed.add(id));
    const existing = areas.find((a) => a.name === name);
    if (existing) existing.routes.push(...fresh);
    else areas.push({ name, routes: fresh });
  };
  const byDepth = (ids: string[]) =>
    ids.sort(
      (a, b) => byId.get(a)!.depth - byId.get(b)!.depth || byId.get(a)!.path.localeCompare(byId.get(b)!.path),
    );

  add('Home', [startId]);
  for (const id of navOrder) {
    const target = byId.get(id);
    if (!target || placed.has(id)) continue;
    const seg = firstSegment(target.path);
    const owned = seg
      ? routes.filter((r) => r.id !== id && firstSegment(r.path) === seg && !inRoleArea(roles.get(r.id)))
      : [];
    add(displayName(target.title, target.path), [id, ...byDepth(owned.map((r) => r.id))]);
  }
  for (const g of ROLE_AREAS)
    add(g.name, byDepth(routes.filter((r) => g.roles.includes(roles.get(r.id)!)).map((r) => r.id)));
  const bySeg = new Map<string, string[]>();
  for (const r of routes.filter((x) => !placed.has(x.id))) {
    const seg = firstSegment(r.path);
    bySeg.set(seg, [...(bySeg.get(seg) ?? []), r.id]);
  }
  for (const [seg, ids] of bySeg) if (seg && ids.length >= 2) add(titleCase(seg), byDepth(ids));
  add(OTHER, byDepth(routes.filter((r) => !placed.has(r.id)).map((r) => r.id)));

  while (areas.length > maxAreas) {
    const smallest = areas
      .slice(1)
      .filter((a) => a.name !== OTHER)
      .sort((a, b) => a.routes.length - b.routes.length)[0];
    if (!smallest) break;
    areas.splice(areas.indexOf(smallest), 1);
    let other = areas.find((a) => a.name === OTHER);
    if (!other) areas.push((other = { name: OTHER, routes: [] }));
    other.routes.push(...smallest.routes);
  }
  const o = areas.findIndex((a) => a.name === OTHER);
  if (o >= 0) areas.push(...areas.splice(o, 1));
  return areas.map((a, i) => ({ id: `a${i + 1}`, name: a.name, routes: a.routes }));
}

/** routeId → "2.03": area number, then position in the area. */
export function screenCodes(areas: Area[]): Map<string, string> {
  const out = new Map<string, string>();
  areas.forEach((a, i) =>
    a.routes.forEach((r, j) => out.set(r, `${i + 1}.${String(j + 1).padStart(2, '0')}`)),
  );
  return out;
}
