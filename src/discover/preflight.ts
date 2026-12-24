import { estimateCalls } from '../figma/call-budget.js';
import { assignTemplates } from '../url/templates.js';
import { classifyUrl, type Scope } from '../url/scope.js';

export interface Estimate {
  /** Figma MCP calls the run will roughly make: captures, polls and organizing. */
  figmaCalls: number;
  pages: number;
  screens: number;
  minutes: number;
  basis: 'sitemap' | 'home-page links';
  note: string;
}

/** The crawler's own limits (schema defaults and the handoff preset); a test keeps these equal to them. */
export const ESTIMATE_DEFAULTS = { samplesPerTemplate: 2, templateFanout: 8, maxPages: 150, viewports: 3 };

/** Seconds one screen takes to capture, from the overview's speed target (20 routes × 3 sizes in 8 minutes). */
const SECONDS_PER_SCREEN = 8;
/** Organizing the file (tokens, kit, site map, flows, cover) runs after the captures. */
const ORGANIZE_MINUTES = 3;

/**
 * A rough size of a run, from addresses seen before any crawling: the sitemap, or else the links on the start page.
 * Pages follow the crawler's own rules (scope, robots, templates, samples per template, page limit).
 */
export function estimateRun(
  rawUrls: string[],
  base: string,
  scope: Scope,
  o: {
    robotsAllow?: (path: string) => boolean;
    samplesPerTemplate: number;
    templateFanout: number;
    maxPages: number;
    viewports: number;
    basis: Estimate['basis'];
  },
): Estimate {
  const kept = new Set<string>([new URL(base).href]);
  for (const raw of rawUrls) {
    const v = classifyUrl(raw, base, scope, o.robotsAllow);
    if (v.ok) kept.add(v.canonical);
  }
  const urls = [...kept];
  const templates = assignTemplates(urls, o.templateFanout);
  const perTemplate = new Map<string, number>();
  for (const u of urls) {
    const t = templates.get(u) ?? u;
    perTemplate.set(t, (perTemplate.get(t) ?? 0) + 1);
  }
  let pages = 0;
  for (const n of perTemplate.values()) pages += Math.min(n, o.samplesPerTemplate);
  pages = Math.min(pages, o.maxPages);
  const screens = pages * o.viewports;
  const minutes = Math.max(1, Math.ceil((screens * SECONDS_PER_SCREEN) / 60) + ORGANIZE_MINUTES);
  return {
    pages,
    screens,
    minutes,
    figmaCalls: estimateCalls(screens),
    basis: o.basis,
    note:
      o.basis === 'sitemap'
        ? 'rough: from the sitemap; menus, dialogs and form steps add screens'
        : 'rough, and probably low: only the links on the start page were counted',
  };
}

/** Whether the start page points at a sign-in: a visible password field, a Sign in button, or a login-like link. */
export function hasSignIn(o: { password: boolean; authButtons: number; links: string[] }): boolean {
  if (o.password || o.authButtons > 0) return true;
  return o.links.some((l) => {
    try {
      return new URL(l).pathname
        .split('/')
        .some((seg) => /^(log[-_]?in|sign[-_]?in|sign[-_]?up|register|account)(\.\w+)?$/i.test(seg));
    } catch {
      return false;
    }
  });
}

/** A site address for a run: http or https, with a host. */
export function parseSiteUrl(input: string): URL | null {
  try {
    const u = new URL(input);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? u : null;
  } catch {
    return null;
  }
}
