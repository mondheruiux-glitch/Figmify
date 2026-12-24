import type { Role, RouteInfo, SiteKind } from './types.js';

export function siteKind(routes: RouteInfo[], roles: Map<string, Role>, authWalls: number): SiteKind {
  const of = (...rs: Role[]) => routes.filter((r) => rs.includes(roles.get(r.id)!));
  const count = (...rs: Role[]) => of(...rs).length;
  const weighted = (...rs: Role[]) => of(...rs).reduce((a, r) => a + Math.max(r.templateCount, 1), 0);
  const total = Math.max(routes.length, 1);
  if (count('product') && (count('cart', 'checkout') || weighted('product') >= 10)) return 'ecommerce';
  if (count('docs') / total >= 0.4) return 'docs';
  if (
    count('dashboard', 'settings', 'account') / total >= 0.3 ||
    (authWalls > 0 && count('dashboard', 'settings'))
  )
    return 'app';
  if (weighted('article') >= 10 || count('article', 'listing') / total >= 0.3) return 'content';
  if (count('pricing') && count('auth')) return 'saas';
  return 'marketing';
}
