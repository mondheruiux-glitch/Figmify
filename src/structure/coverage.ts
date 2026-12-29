import type { RunConfig } from '../config/schema.js';
import type { CoverageRow, Store } from '../store/db.js';
import { screenCodes, displayName } from './areas.js';
import type { Blueprint } from './blueprint.js';
import { clean } from './spec.js';
import { routePath } from '../url/normalize.js';

/** One thing the capture did not (fully) get, in plain words, with what would capture it. */
export interface Gap {
  /** The page, address pattern or control (≤ 60 characters). */
  label: string;
  /** A coverage reason (`unsafe`, `needs-example`, …) or `failed`, for tests and the CLI. */
  kind: string;
  reason: string;
  fix: string;
}

const WHY: Record<string, { reason: string; fix: (label: string) => string }> = {
  shared: {
    reason: 'the same header or footer control is on many pages, so it is captured once',
    fix: () => 'nothing to do: its screen is on the page named here',
  },
  unsafe: {
    reason: 'opening it changes something (a delete, send or pay action)',
    fix: () => 'lmcap never opens it. Capture it by hand if you know it is safe.',
  },
  'needs-example': {
    reason: 'its address has a placeholder (an id) and no example was found',
    fix: (label) => {
      const path = /^\/\S*$/.test(label) ? label.replace(/\/:[A-Za-z_]+/g, '/42') : '/section/42';
      return `add --include ${path} (a real example address) and scan again`;
    },
  },
  robots: {
    reason: 'robots.txt asks crawlers to stay out',
    fix: () => 'allow the path in robots.txt if the site is yours',
  },
  budget: {
    reason: 'over the limit for this page or run',
    fix: () => 'raise the limit (--max-pages, or interactions.maxStatesPerRoute) and scan again',
  },
  'needs-login': {
    reason: 'it needs a login',
    fix: () => 'run lmcap login, then capture again',
  },
  'server-step': {
    reason: 'the next step needs the server (a publish, pay or submit button is never pressed)',
    fix: () => 'add the later steps as states by hand (the manifest)',
  },
  blank: {
    reason: 'the page stayed blank, so no empty screen was made',
    fix: () => 'open it in a private window: it may need a login, or more time (readySelectors)',
  },
  'empty-media': {
    reason: 'a video or an embedded page showed nothing, so its place is empty',
    fix: () => 'if it needs a click or a login to start, add that as a state by hand (the manifest)',
  },
  failed: {
    reason: 'the capture failed',
    fix: () => 'run /lmcap again: failed screens are retried',
  },
  language: {
    reason: 'lmcap has no delete or pay words for this language, so it only opened tabs and menus',
    fix: () => 'add the screens behind other buttons as states by hand (the manifest)',
  },
  unreachable: {
    reason: 'the page did not load during the scan',
    fix: () => 'check the page in a browser, then scan again with --fresh',
  },
  sampled: {
    reason: 'other pages with this layout are in the file as examples',
    fix: () => 'scan again with --samples 2, or --samples all',
  },
  'off-scope': {
    reason: 'it is outside the pages you allowed',
    fix: (label) => `add --include ${/^\/\S*$/.test(label) ? label : '<path>'}`,
  },
};

/** Which coverage reason a form walker's note belongs to. */
export function noteReason(note: string): CoverageRow['reason'] {
  if (/sign-in needed/.test(note)) return 'needs-login';
  if (/left empty on purpose/.test(note)) return 'unsafe';
  if (/could not be (completed|explored)/.test(note)) return 'failed';
  return 'server-step';
}

const gap = (label: string, kind: string, detail = ''): Gap => {
  const w = WHY[kind] ?? { reason: kind, fix: () => '' };
  return {
    label: clean(label, 60),
    kind,
    reason: detail ? `${w.reason} (${clean(detail, 100)})` : w.reason,
    fix: w.fix(label),
  };
};

/**
 * What is in the file and what is not, from one place: the coverage table, skipped routes and failed jobs.
 * The Read me, the Site map and `lmcap report` all read this, so they never disagree.
 */
export function buildCoverage(store: Store, runId: string, config: RunConfig, bp: Blueprint) {
  const jobs = store.listJobs(runId);
  const done = jobs.filter((j) => j.status === 'completed');
  const routes = store.listRoutes(runId);
  const kept = routes.filter((r) => r.status === 'keep');
  const gaps: Gap[] = [];
  const seen = new Set<string>();
  const add = (g: Gap) => {
    const key = `${g.kind}|${g.label}|${g.reason}`;
    if (seen.has(key)) return;
    seen.add(key);
    gaps.push(g);
  };
  for (const c of store.listCoverage(runId)) {
    if (c.status === 'captured' || !c.reason || c.reason === 'soft-404' || c.reason === 'duplicate') continue;
    const note = typeof c.detail?.note === 'string' ? c.detail.note : '';
    add(gap(c.label, c.reason, note));
  }
  for (const r of routes) {
    if (r.status !== 'skipped') continue;
    const path = routePath(r.canonical);
    if (r.skipReason === 'auth-required') add(gap(path, 'needs-login'));
    else if (r.skipReason === 'max-pages') add(gap(path, 'budget', 'page limit reached'));
    else if (r.skipReason === 'redirect-off-scope') add(gap(path, 'off-scope', 'it redirects elsewhere'));
    else if (r.skipReason === 'nav-failed' || r.skipReason === 'blocked') add(gap(path, 'unreachable'));
    // A 404 or 410 is a dead link, not a screen; any other error answer hides one.
    else if (/^http-(?!404$|410$)\d+$/.test(r.skipReason ?? ''))
      add(gap(path, 'unreachable', `HTTP ${r.skipReason!.slice(5)}`));
  }
  // Pages of one template are sampled: one line per template with the count, not one per page.
  const sampled = new Map<string, number>();
  for (const r of routes)
    if (r.skipReason === 'template-sample-limit') sampled.set(r.template, (sampled.get(r.template) ?? 0) + 1);
  for (const [template, n] of sampled)
    add(gap(template, 'sampled', `${n} more page${n === 1 ? '' : 's'} not captured`));
  const vps = new Map(config.viewports.map((v) => [v.id, v]));
  for (const j of jobs.filter((x) => x.status === 'failed')) {
    const r = store.getRoute(j.routeId);
    const state = j.stateKey ? (store.getState(runId, j.routeId, j.stateKey)?.name ?? '') : '';
    const label = [displayName(r.title ?? '', routePath(r.canonical)), vps.get(j.viewportId)?.label, state]
      .filter(Boolean)
      .join(' · ');
    if (j.errorCode === 'LMC-CAP-007') add(gap(label, 'blank'));
    else add(gap(label, 'failed', j.errorCode ?? ''));
  }

  // Once per page, whatever the size.
  for (const id of new Set(done.filter((j) => (j.timings?.mediaEmpty ?? 0) > 0).map((j) => j.routeId))) {
    const r = store.getRoute(id);
    add(gap(displayName(r.title ?? '', routePath(r.canonical)), 'empty-media'));
  }

  const codes = screenCodes(bp.areas);
  const frames = (ids: string[]) => done.filter((j) => ids.includes(j.routeId)).length;
  return {
    inFile: {
      pages: kept.length,
      screens: done.length,
      states: done.filter((j) => j.stateKey).length,
      hidden: kept.filter((r) => r.hidden).length,
      flows: bp.flows.length,
      sizes: config.viewports.map((v) => v.label),
      areas: bp.areas.map((a) => ({
        name: a.name,
        pages: a.routes.length,
        screens: frames(a.routes),
        first: codes.get(a.routes[0] ?? '') ?? '',
      })),
    },
    notCaptured: gaps,
  };
}
export type Coverage = ReturnType<typeof buildCoverage>;
