import type { BrowserContext, Request } from 'playwright';
import picomatch from 'picomatch';
import { inScope, type Scope } from '../url/scope.js';
import { isReadOnlyGraphQL } from './graphql.js';
import { holdBack } from './hands-off.js';

export type PageMode = 'capture' | 'discover';
export interface BlockedRequest {
  url: string;
  method: string;
  reason: 'mutation' | 'off-scope' | 'tracker';
}
export interface GuardOptions {
  scope: Scope;
  mutationGuard: 'strict' | 'graphql-read';
  allowPost: string[];
  figmaEndpointPrefix: string;
  blockTrackers: boolean;
  onBlocked?: (b: BlockedRequest) => void;
}

export const TRACKERS =
  /(googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|connect\.facebook\.net|facebook\.com\/tr|static\.hotjar\.com|script\.hotjar\.com|cdn\.segment\.com|api\.segment\.io|cdn\.mxpnl\.com|api-js\.mixpanel\.com|clarity\.ms|fullstory\.com|heapanalytics\.com|js\.hs-scripts\.com|js\.hs-analytics\.net|bat\.bing\.com|snap\.licdn\.com|px\.ads\.linkedin\.com|analytics\.tiktok\.com|widget\.intercom\.io|js\.intercomcdn\.com|plausible\.io\/api|cdn\.amplitude\.com)/i;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// A popup's first navigation has no frame yet, and asking for it throws: it is a top-level page.
function isTopLevel(request: Request): boolean {
  try {
    return request.frame().parentFrame() === null;
  } catch {
    return true;
  }
}

export async function installGuards(
  ctx: BrowserContext,
  o: GuardOptions & { mode: PageMode },
): Promise<void> {
  const allowPost = o.allowPost.length ? picomatch(o.allowPost) : () => false;
  await ctx.route(
    (u) => !u.href.startsWith(o.figmaEndpointPrefix),
    async (route, request) => {
      const url = request.url();
      const method = request.method();
      if (o.blockTrackers && TRACKERS.test(url)) {
        o.onBlocked?.({ url, method, reason: 'tracker' });
        return route.abort('blockedbyclient');
      }
      if (o.mode === 'discover' && ['image', 'media', 'font'].includes(request.resourceType()))
        return route.abort('blockedbyclient');
      // Once lmcap is clicking, a GET can be a change too (`/items/7/delete`).
      if (holdBack(request)) {
        o.onBlocked?.({ url, method, reason: 'mutation' });
        return route.abort('blockedbyclient');
      }
      if (!SAFE_METHODS.has(method)) {
        const path = (() => {
          try {
            return new URL(url).pathname;
          } catch {
            return url;
          }
        })();
        const readOnly =
          o.mutationGuard === 'graphql-read' && method === 'POST' && isReadOnlyGraphQL(request.postData());
        if (readOnly || allowPost(path)) return route.fallback();
        o.onBlocked?.({ url, method, reason: 'mutation' });
        return route.abort('blockedbyclient');
      }
      if (request.isNavigationRequest() && isTopLevel(request) && !inScope(url, o.scope)) {
        o.onBlocked?.({ url, method, reason: 'off-scope' });
        return route.abort('blockedbyclient');
      }
      return route.fallback();
    },
  );
}
