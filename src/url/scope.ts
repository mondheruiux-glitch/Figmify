import picomatch from 'picomatch';
import type { RunConfig } from '../config/schema.js';
import { normalizeUrl } from './normalize.js';

export interface Scope {
  origins: string[];
  pathPrefixes: string[];
  include: string[];
  exclude: string[];
  hashRouting: boolean | 'auto';
}

export type UrlVerdict =
  | { ok: true; canonical: string; fetchUrl: string }
  | {
      ok: false;
      reason: 'invalid' | 'off-scope' | 'destructive' | 'binary' | 'excluded' | 'not-included' | 'robots';
    };

/** Whole words in the path or query that mean "this URL changes something". Conservative on purpose. */
export const DESTRUCTIVE_URL =
  /(^|[/_\-.?=&])(log-?out|log-?off|sign-?out|signoff|delete|destroy|remove|erase|purge|unsubscribe|deactivate|disable|revoke|cancel|terminate|checkout|purchase|payments?|pay|buy|order|orders\/new|place-order|add-to-cart|cart\/add|billing\/confirm|reset-password|transfer|withdraw|wp-login|wp-admin|supprimer|deconnexion|se-deconnecter|eliminar|borrar|cerrar-sesion|loeschen|abmelden)(?=$|[/_\-.?=&])/i;

const BINARY =
  /\.(pdf|zip|gz|tgz|tar|rar|7z|dmg|pkg|exe|msi|apk|ipa|mp4|mov|webm|mkv|mp3|wav|ogg|png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|csv|xlsx?|docx?|pptx?|json|xml|rss|atom|txt|ics|vcf|woff2?|ttf|otf|eot|css|js|map)$/i;

export function scopeFromConfig(c: RunConfig): Scope {
  return {
    origins: [new URL(c.startUrl).origin, ...c.scope.extraOrigins.map((o) => new URL(o).origin)],
    pathPrefixes: c.scope.pathPrefixes,
    include: c.scope.include,
    exclude: c.scope.exclude,
    hashRouting: c.scope.hashRouting,
  };
}

export function inScope(url: string, scope: Scope): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!scope.origins.includes(u.origin)) return false;
  if (!scope.pathPrefixes.length) return true;
  return scope.pathPrefixes.some(
    (p) => u.pathname === p || u.pathname.startsWith(p.endsWith('/') ? p : `${p}/`),
  );
}

const matcherCache = new Map<string, (s: string) => boolean>();
function matches(patterns: string[], target: string): boolean {
  if (!patterns.length) return false;
  const key = patterns.join('\n');
  let m = matcherCache.get(key);
  if (!m) {
    m = picomatch(patterns, { dot: true });
    matcherCache.set(key, m);
  }
  return m(target);
}

export function classifyUrl(
  raw: string,
  base: string,
  scope: Scope,
  robotsAllow?: (path: string) => boolean,
): UrlVerdict {
  const n = normalizeUrl(raw, base, { hashRouting: scope.hashRouting });
  if (!n) return { ok: false, reason: 'invalid' };
  if (!inScope(n.canonical, scope)) return { ok: false, reason: 'off-scope' };
  const u = new URL(n.canonical);
  const pathQuery = `${u.pathname}${u.search}`;
  if (DESTRUCTIVE_URL.test(pathQuery)) return { ok: false, reason: 'destructive' };
  if (BINARY.test(u.pathname)) return { ok: false, reason: 'binary' };
  if (matches(scope.exclude, u.pathname)) return { ok: false, reason: 'excluded' };
  if (scope.include.length && !matches(scope.include, u.pathname))
    return { ok: false, reason: 'not-included' };
  if (robotsAllow && !robotsAllow(pathQuery)) return { ok: false, reason: 'robots' };
  return { ok: true, canonical: n.canonical, fetchUrl: n.fetchUrl };
}
