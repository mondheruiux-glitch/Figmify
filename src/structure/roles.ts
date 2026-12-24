import type { Role, RouteInfo } from './types.js';

/** Template paths that end in a collection placeholder, without that suffix: "/blog/:item" → "/blog". */
export function collectionParents(routes: RouteInfo[]): Set<string> {
  const out = new Set<string>();
  for (const r of routes) {
    const path = r.template.split('?')[0]!;
    if (/\/:(item|slug|num|uuid|hash|date)$/.test(path)) out.add(path.replace(/\/:[a-z]+$/, '') || '/');
  }
  return out;
}

const has = (path: string, re: RegExp) => re.test(path);

/** Rules in priority order. Deterministic; uses URL patterns and structured signals only. */
export function roleOf(r: RouteInfo, parents: Set<string>): Role {
  const p = r.path.toLowerCase().replace(/\/+$/, '') || '/';
  const s = r.signals;
  const t = r.template.split('?')[0]!.toLowerCase();
  if (p === '/') return 'home';
  if (r.httpStatus === 404 || /\b(404|not found)\b/i.test(r.title)) return 'error';
  if (has(p, /\/(log-?in|sign-?in|sign-?up|register|forgot|reset-password|auth|join)(\/|$)/) || s?.password)
    return 'auth';
  if (has(p, /\/(checkout|payment)(\/|$)/)) return 'checkout';
  if (has(p, /\/(cart|basket|bag)(\/|$)/)) return 'cart';
  if (has(p, /\/search(\/|$)/) || /[?&](q|query|s)=/.test(r.canonical)) return 'search';
  if (has(p, /\/(privacy|terms|legal|cookies?|imprint|impressum|gdpr|accessibility|disclaimer)(\/|$)/))
    return 'legal';
  if (has(p, /\/(docs?|documentation|guides?|reference|api|manual)(\/|$)/)) return 'docs';
  if (has(p, /\/(dashboard|overview)(\/|$)/)) return 'dashboard';
  if (has(p, /\/(settings|preferences)(\/|$)/)) return 'settings';
  if (has(p, /\/(account|profile|billing|orders|my-)/)) return 'account';
  if (s?.product || /\/(products?|shop|store|items?|p)\/:/.test(t)) return 'product';
  if (s?.article || /\/(blog|news|articles?|posts?|stories|insights|journal|magazine)\/:/.test(t))
    return 'article';
  if (parents.has(p) || has(p, /\/(blog|news|products|shop|store|collections?|category|categories|catalog)$/))
    return 'listing';
  if (has(p, /\/(pricing|plans|price)(\/|$)/) || (s?.prices ?? 0) >= 3) return 'pricing';
  if (has(p, /\/(contact|support|help|faq)(\/|$)/)) return 'contact';
  if (has(p, /\/(about|company|team|careers|jobs|press|mission)(\/|$)/)) return 'about';
  if ((s?.forms ?? 0) > 0 && (s?.inputs ?? 0) >= 3) return 'form';
  return 'content';
}
