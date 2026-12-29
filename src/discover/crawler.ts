import type { BrowserPool } from '../browser/pool.js';
import { NetworkTracker } from '../browser/network-tracker.js';
import type { RunConfig } from '../config/schema.js';
import { PRESETS, type Viewport } from '../config/viewports.js';
import { AppError } from '../errors.js';
import { redactUrl } from '../log.js';
import type { CoverageRow, RouteSource, ViaStep } from '../store/db.js';
import { normalizeUrl } from '../url/normalize.js';
import { parseRobots, robotsAllows, type RobotsRules } from '../url/robots.js';
import { classifyUrl, inScope, type Scope } from '../url/scope.js';
import { collectSitemapUrls } from '../url/sitemap.js';
import { groupPages, menuPages, oneOfPattern, templateOf } from '../url/templates.js';
import { createLimiter, shortHash, sleep } from '../util.js';
import { probePage, type ProbedView } from './click-probe.js';
import { simhash64, structureHash } from './fingerprint.js';
import { parseNextBuildManifest } from './frameworks.js';
import { collectPageFacts, type PageFacts } from './page-facts.js';
import { readPageText } from './page-text.js';
import { mineRoutes, MINING_LIMITS, patternMatches } from './route-mining.js';
import { fingerprintNotFound, isSoft404, wordsOf, type NotFoundFingerprint } from './soft404.js';
import { textDigest } from './text-digest.js';
import type { AnchorFact, PageSignals } from '../structure/types.js';

export interface DiscoverOptions {
  startUrl: string;
  scope: Scope;
  maxPages: number;
  maxDepth: number;
  samplesPerTemplate: number;
  /** Address patterns the user named: pages that match one are one kind. */
  oneOf: string[];
  templateFanout: number;
  useSitemap: boolean;
  respectRobots: boolean;
  concurrency: number;
  politeDelayMs: number;
  extraRoutes: string[];
  structureDedupe: boolean;
  navTimeoutMs: number;
  viewport: Viewport;
  mineRoutes: boolean;
  soft404: boolean;
  clickProbe: {
    enabled: boolean;
    workers: number;
    maxPerPage: number;
    maxTotal: number;
    steadyMs: number;
    timeBudgetMs: number;
  };
  /** Second pass of the click probe at a phone size, for controls the desktop page does not show. */
  mobileViewport?: Viewport;
}

export interface DiscoveredRoute {
  canonical: string;
  fetchUrl: string;
  depth: number;
  source: RouteSource;
  ord: number;
  template: string;
  status: number;
  title?: string;
  structureHash?: string;
  layout?: string[];
  textHash?: string;
  simhash?: string;
  media?: string[];
  crossOriginSheets?: string[];
  anchors?: AnchorFact[];
  signals?: PageSignals;
  textSimhash?: string;
  textSample?: string;
  /** The page that led here first, and the control clicked there (click routes). */
  parent?: string;
  click?: { key: string; label: string };
  /** Shortest known path from the start page. */
  via?: ViaStep[];
  /** No `<a href>` anywhere led here. */
  hidden?: boolean;
  skipReason?: string;
  duplicateOf?: string;
}
/** A screen of a route that needs a click, not a URL: a view, or an overlay a click opened. */
export interface DiscoveredView extends ProbedView {
  canonical: string;
  /** Set when only that viewport shows the control. */
  viewport?: string;
}
/** A click that led from one page to another, for the link graph. */
export interface ClickEdge {
  from: string;
  to: string;
  label: string;
  key: string;
  region: string;
}
export interface DiscoveryResult {
  routes: DiscoveredRoute[];
  rejected: Array<{ url: string; reason: string }>;
  visited: number;
  ms: number;
  views: DiscoveredView[];
  clickEdges: ClickEdge[];
  /** What was found and left out, with reasons. */
  coverage: CoverageRow[];
  hidden: { click: number; mined: number; views: number; notFound: number };
  mining: { candidates: number; dropped: number };
  clicks: { made: number; skipped: number };
}

export function discoverOptionsFrom(c: RunConfig, scope?: Scope): DiscoverOptions {
  return {
    startUrl: c.startUrl,
    scope: scope ?? {
      origins: [new URL(c.startUrl).origin, ...c.scope.extraOrigins.map((o) => new URL(o).origin)],
      pathPrefixes: c.scope.pathPrefixes,
      include: c.scope.include,
      exclude: c.scope.exclude,
      hashRouting: c.scope.hashRouting,
    },
    maxPages: c.discovery.maxPages,
    maxDepth: c.discovery.maxDepth,
    samplesPerTemplate: c.discovery.samplesPerTemplate,
    oneOf: c.discovery.oneOf,
    templateFanout: c.discovery.templateFanout,
    useSitemap: c.discovery.useSitemap,
    respectRobots: c.scope.respectRobots,
    concurrency: c.discovery.concurrency,
    politeDelayMs: c.discovery.politeDelayMs,
    extraRoutes: c.discovery.extraRoutes,
    structureDedupe: c.discovery.structureDedupe,
    navTimeoutMs: Math.min(c.run.navTimeoutMs, 20_000),
    viewport: PRESETS.desktop!,
    mineRoutes: c.discovery.mineRoutes,
    soft404: c.discovery.soft404,
    clickProbe: c.discovery.clickProbe,
    ...(c.viewports.find((v) => v.isMobile) ? { mobileViewport: c.viewports.find((v) => v.isMobile)! } : {}),
  };
}

interface QueueItem {
  canonical: string;
  fetchUrl: string;
  depth: number;
  source: RouteSource;
  ord: number;
  parent?: string;
  click?: { key: string; label: string };
}

const MAX_ROUNDS = 6;
/** After the steady time, this many clicks in a row without a new screen end the click search. */
const BARREN_CLICKS = 80;

/** Whether the click search makes one more click: a large site gets longer, one with nothing left does not. */
export const mayClick = (
  s: { made: number; barren: number; ms: number },
  o: { maxTotal: number; steadyMs: number; timeBudgetMs: number },
): boolean =>
  s.made < o.maxTotal && s.ms <= o.timeBudgetMs && (s.ms <= o.steadyMs || s.barren < BARREN_CLICKS);

export async function discover(
  pool: BrowserPool,
  o: DiscoverOptions,
  hooks: {
    onPage?: (r: DiscoveredRoute, visited: number) => void;
    onClick?: (e: { outcome: string; ms: number }) => void;
  } = {},
): Promise<DiscoveryResult> {
  const t0 = Date.now();
  const start = normalizeUrl(o.startUrl, o.startUrl, { hashRouting: o.scope.hashRouting });
  if (!start) throw new AppError('LMC-CFG-001', 'start URL');
  const origin = new URL(start.canonical).origin;
  const ctx = await pool.context(o.viewport, 'discover');
  const get = async (u: string) => {
    const r = await ctx.request.get(u, { timeout: 10_000, failOnStatusCode: false });
    return { status: r.status(), body: await r.body() };
  };

  let robots: RobotsRules | null = null;
  if (o.respectRobots) {
    const r = await get(`${origin}/robots.txt`).catch(() => null);
    if (r?.status === 200) robots = parseRobots(r.body.toString('utf8'), origin);
  }
  const allow = robots ? (p: string) => robotsAllows(robots!, p) : undefined;

  const seen = new Set<string>();
  const queue: QueueItem[] = [];
  const rejected: DiscoveryResult['rejected'] = [];
  /** Pages an `<a href>` pointed to, whether or not they were new. */
  const linked = new Set<string>();
  /** How a route was first reached, kept when a better source (a click) turns up later. */
  const how = new Map<
    string,
    { source: RouteSource; parent?: string; click?: { key: string; label: string } }
  >();
  const coverage = new Map<string, CoverageRow>();
  const note = (c: CoverageRow) => {
    if (!coverage.has(c.key)) coverage.set(c.key, c);
  };
  let ord = 0;
  const enqueue = (
    raw: string,
    base: string,
    depth: number,
    source: RouteSource,
    from?: { parent: string; click?: { key: string; label: string } },
  ): boolean => {
    if (depth > o.maxDepth) return false;
    const v = classifyUrl(raw, base, o.scope, allow);
    if (!v.ok) {
      if (rejected.length < 1000 && v.reason !== 'invalid')
        rejected.push({ url: redactUrl(raw), reason: v.reason });
      return false;
    }
    if (source === 'link') linked.add(v.canonical);
    if (seen.has(v.canonical)) {
      // A click is the better answer to "how do I get there" than a router table or a sitemap.
      const h = how.get(v.canonical);
      if (source === 'click' && h && ['mined', 'framework', 'sitemap'].includes(h.source))
        how.set(v.canonical, { source: 'click', ...(from ? from : {}) });
      return false;
    }
    seen.add(v.canonical);
    how.set(v.canonical, { source, ...(from ? from : {}) });
    queue.push({
      canonical: v.canonical,
      fetchUrl: v.fetchUrl,
      depth,
      source,
      ord: ord++,
      ...(from ? from : {}),
    });
    return true;
  };

  enqueue(o.startUrl, o.startUrl, 0, 'start');
  for (const r of o.extraRoutes) enqueue(r, start.canonical, 0, 'manifest');
  if (o.useSitemap)
    for (const u of await collectSitemapUrls(origin, robots, get, { maxUrls: o.maxPages * 20 }))
      enqueue(u, start.canonical, 1, 'sitemap');

  // What the site shows for an address that does not exist: pages that only show it are not screens.
  let notFound: NotFoundFingerprint[] = [];
  if (o.soft404) {
    notFound = await fingerprintNotFound(
      pool,
      {
        startUrl: start.canonical,
        scope: o.scope,
        viewport: o.viewport,
        navTimeoutMs: o.navTimeoutMs,
        ...(allow ? { robotsAllow: allow } : {}),
      },
      () => shortHash(`${Math.random()}${Date.now()}`, 8),
    );
    // A page for an unknown address that is not the start page is a screen designers want (the 404 screen).
    const own = notFound.find(
      (f) =>
        f.status < 400 &&
        f.finalCanonical === normalizeUrl(f.url, f.url, { hashRouting: o.scope.hashRouting })?.canonical,
    );
    if (own) enqueue(own.url, own.url, 1, '404');
  }

  const results: DiscoveredRoute[] = [];
  const perTemplate = new Map<string, number>();
  const maxVisits = o.maxPages * 3;
  let visited = 0;
  let active = 0;
  let nextChecked = false;
  /** Same-origin script bodies seen while loading pages: the input of route mining. */
  const scripts = new Map<string, string>();
  const scriptBytes = { n: 0 };
  let minedAt = 0;

  const worker = async () => {
    for (;;) {
      if (!queue.length) {
        if (!active) return;
        await sleep(20);
        continue;
      }
      if (visited >= maxVisits) return;
      queue.sort((a, b) => a.depth - b.depth || a.ord - b.ord);
      const item = queue.shift()!;
      const tmpl = oneOfPattern(item.canonical, o.oneOf) ?? templateOf(item.canonical);
      const count = perTemplate.get(tmpl) ?? 0;
      if (count > o.samplesPerTemplate) {
        results.push({ ...item, template: tmpl, status: 0, skipReason: 'template-sample-limit' });
        continue;
      }
      perTemplate.set(tmpl, count + 1);
      visited++;
      active++;
      try {
        const r = await visit(
          pool,
          item,
          o,
          tmpl,
          o.mineRoutes && count === 0 ? { origin, scripts, bytes: scriptBytes } : undefined,
        );
        results.push(r.route);
        hooks.onPage?.(r.route, visited);
        if (r.facts) {
          for (const l of r.facts.links)
            enqueue(l, r.finalUrl, item.depth + 1, 'link', { parent: item.canonical });
          if (!nextChecked && r.facts.nextBuildId) {
            nextChecked = true;
            const m = await get(`${origin}/_next/static/${r.facts.nextBuildId}/_buildManifest.js`).catch(
              () => null,
            );
            if (m?.status === 200)
              for (const p of parseNextBuildManifest(m.body.toString('utf8')))
                enqueue(p, origin, 1, 'framework');
          }
        }
      } finally {
        active--;
      }
      if (o.politeDelayMs) await sleep(o.politeDelayMs);
    }
  };
  const drain = () => Promise.all(Array.from({ length: o.concurrency }, worker));

  // ── route mining: the site's own router tables ──────────────────────────
  const mining = { candidates: 0, dropped: 0 };
  let startHtml: string | null = null;
  const mine = async (): Promise<number> => {
    if (!o.mineRoutes || scripts.size === minedAt) return 0;
    minedAt = scripts.size;
    if (startHtml === null)
      startHtml = (await get(start.fetchUrl).catch(() => null))?.body.toString('utf8', 0, 512_000) ?? '';
    const baseHref = /<base[^>]+href=["']([^"']+)["']/i.exec(startHtml)?.[1];
    let baseDir = new URL(start.canonical).pathname.replace(/[^/]*$/, '');
    if (baseHref) {
      try {
        baseDir = new URL(baseHref, start.canonical).pathname.replace(/[^/]*$/, '');
      } catch {
        /* keep the start URL's directory */
      }
    }
    const res = mineRoutes({
      html: startHtml,
      scripts: [...scripts].map(([url, body]) => ({ url, body })),
      baseDir: baseDir || '/',
    });
    mining.candidates = Math.max(mining.candidates, res.candidates.length);
    mining.dropped = Math.max(mining.dropped, res.dropped);
    let added = 0;
    for (const c of res.candidates) {
      const concrete = results.some((r) => patternMatches(c.path, new URL(r.canonical).pathname));
      if (c.dynamic) {
        // A route with a parameter: only a link to an example makes a page. Without one it is listed, not guessed.
        if (!concrete)
          note({
            key: `mined:${c.path}`,
            label: c.path,
            status: 'not-captured',
            reason: 'needs-example',
            detail: { framework: c.framework },
          });
        continue;
      }
      const raw = origin + c.path;
      const v = classifyUrl(raw, start.canonical, o.scope, allow);
      if (!v.ok) {
        const reason = v.reason === 'destructive' ? 'unsafe' : v.reason === 'robots' ? 'robots' : null;
        if (reason)
          note({
            key: `mined:${c.path}`,
            label: c.path,
            status: 'not-captured',
            reason,
            detail: { framework: c.framework },
          });
        continue;
      }
      if (enqueue(raw, start.canonical, 1, 'mined')) added++;
    }
    return added;
  };

  // ── click probe: screens behind controls that are not links ─────────────
  const views: DiscoveredView[] = [];
  const clickEdges: ClickEdge[] = [];
  const clicks = { made: 0, skipped: 0 };
  const probed = new Set<string>();
  const chromeSeen = new Set<string>();
  const labelsAtDesktop = new Map<string, Set<string>>();
  const probeStart = Date.now();
  const deadline = probeStart + o.clickProbe.timeBudgetMs;
  /** Clicks since the last new screen. */
  let barren = 0;
  const found = new Set<string>();
  let snapshot: Awaited<ReturnType<BrowserPool['storageSnapshot']>> | undefined;
  const probeRound = async (): Promise<number> => {
    if (!o.clickProbe.enabled) return 0;
    const targets = results.filter(
      (r) => !r.skipReason && r.status > 0 && r.status < 400 && !probed.has(templateOf(r.canonical)),
    );
    const firsts = new Map<string, DiscoveredRoute>();
    for (const r of targets) if (!firsts.has(templateOf(r.canonical))) firsts.set(templateOf(r.canonical), r);
    if (!firsts.size) return 0;
    for (const t of firsts.keys()) probed.add(t);
    snapshot ??= await pool.storageSnapshot(o.viewport);
    const limit = createLimiter(o.clickProbe.workers);
    let added = 0;
    const take = () => {
      if (!mayClick({ made: clicks.made, barren, ms: Date.now() - probeStart }, o.clickProbe)) return false;
      clicks.made++;
      barren++;
      return true;
    };
    const handle = (page: DiscoveredRoute, res: Awaited<ReturnType<typeof probePage>>, viewport?: string) => {
      for (const r of res.routes) {
        if (
          enqueue(r.fetchUrl, page.canonical, page.depth + 1, 'click', {
            parent: page.canonical,
            click: r.click,
          })
        )
          added++;
        clickEdges.push({
          from: page.canonical,
          to: r.canonical,
          label: r.click.label,
          key: r.click.key,
          region: r.region,
        });
      }
      for (const v of res.views)
        views.push({ ...v, canonical: page.canonical, ...(viewport ? { viewport } : {}) });
      for (const x of res.rejected) {
        const reason = x.reason === 'destructive' ? 'unsafe' : x.reason === 'robots' ? 'robots' : null;
        if (reason) {
          const path = (() => {
            try {
              return new URL(x.url).pathname;
            } catch {
              return x.url.slice(0, 60);
            }
          })();
          note({
            key: `click:${path}`,
            label: path,
            status: 'not-captured',
            reason,
            detail: { control: x.label.slice(0, 60) },
          });
        }
      }
      clicks.skipped += res.budgetLeft;
      if (res.unknownLang)
        note({
          key: `lang:${res.unknownLang}`,
          label: `Buttons on pages in "${res.unknownLang}"`,
          status: 'not-captured',
          reason: 'language',
          detail: null,
        });
    };
    await Promise.all(
      [...firsts.values()].map((page) =>
        limit(async () => {
          const common = {
            scope: o.scope,
            ...(allow ? { robotsAllow: allow } : {}),
            snapshot: snapshot!,
            maxPerPage: o.clickProbe.maxPerPage,
            takeClick: take,
            deadline,
            navTimeoutMs: o.navTimeoutMs,
            chromeSeen,
            onScreen: (key: string) => {
              if (found.has(key) || seen.has(key)) return;
              found.add(key);
              barren = 0;
            },
            ...(hooks.onClick ? { onClick: hooks.onClick } : {}),
          };
          try {
            const desktop = await probePage(pool, page.fetchUrl, { ...common, vp: o.viewport });
            labelsAtDesktop.set(page.canonical, new Set(desktop.labels));
            handle(page, desktop);
            if (o.mobileViewport && o.mobileViewport.id !== o.viewport.id) {
              // Only what the phone layout adds: bottom tab bars, menu buttons.
              const mobile = await probePage(pool, page.fetchUrl, {
                ...common,
                vp: o.mobileViewport,
                skipLabels: labelsAtDesktop.get(page.canonical)!,
              });
              handle(page, mobile, o.mobileViewport.id);
            }
          } catch {
            /* a page that will not load for the probe is still a page */
          }
        }),
      ),
    );
    return added;
  };

  for (let round = 0; round < MAX_ROUNDS; round++) {
    await drain();
    const found = (await mine()) + (await probeRound());
    if (!found && !queue.length) break;
  }
  // The visit limit ends discovery with addresses still waiting: say how many, never drop them silently.
  if (queue.length)
    note({
      key: 'discover:visit-limit',
      label: `${queue.length} more address${queue.length === 1 ? '' : 'es'}`,
      status: 'not-captured',
      reason: 'budget',
      detail: { note: 'found but never opened: page limit reached' },
    });
  if (clicks.skipped > 0)
    note({
      key: 'click:budget',
      label: 'Click probe stopped early',
      status: 'skipped',
      reason: 'budget',
      detail: { skipped: clicks.skipped },
    });

  const withHow = results.map((r) => {
    const h = how.get(r.canonical);
    return h && r.source !== 'start' ? { ...r, source: h.source, parent: h.parent, click: h.click } : r;
  });
  const routes = finalize(withHow, o, notFound, linked, start.canonical, note, clickEdges);
  const hidden = {
    click: routes.filter((r) => !r.skipReason && r.source === 'click').length,
    mined: routes.filter((r) => !r.skipReason && (r.source === 'mined' || r.source === 'framework')).length,
    views: views.length,
    notFound: routes.filter((r) => !r.skipReason && r.source === '404').length,
  };
  return {
    routes,
    rejected,
    visited,
    ms: Date.now() - t0,
    views,
    clickEdges,
    coverage: [...coverage.values()],
    hidden,
    mining,
    clicks,
  };
}

async function visit(
  pool: BrowserPool,
  item: QueueItem,
  o: DiscoverOptions,
  template: string,
  collect?: { origin: string; scripts: Map<string, string>; bytes: { n: number } },
): Promise<{ route: DiscoveredRoute; facts?: PageFacts; finalUrl: string }> {
  const base: DiscoveredRoute = { ...item, template, status: 0 };
  const page = await pool.newPage(o.viewport, 'discover');
  const tracker = new NetworkTracker(page);
  const bodies: Array<Promise<void>> = [];
  if (collect)
    // Script bodies of this page, for route mining. Same origin only; limits as in MINING_LIMITS.
    page.on('response', (resp) => {
      if (resp.request().resourceType() !== 'script') return;
      const u = resp.url();
      if (new URL(u).origin !== collect.origin || collect.scripts.has(u)) return;
      if (collect.bytes.n >= MINING_LIMITS.totalBytes) return;
      collect.scripts.set(u, '');
      bodies.push(
        resp
          .body()
          .then((b) => {
            const text = b.toString('utf8', 0, MINING_LIMITS.fileBytes);
            collect.scripts.set(u, text);
            collect.bytes.n += text.length;
          })
          .catch(() => void collect.scripts.delete(u)),
      );
    });
  try {
    const resp = await page.goto(item.fetchUrl, { waitUntil: 'domcontentloaded', timeout: o.navTimeoutMs });
    const status = resp?.status() ?? 0;
    const finalUrl = page.url();
    if (!inScope(finalUrl, o.scope))
      return { route: { ...base, status, skipReason: 'redirect-off-scope' }, finalUrl };
    if (status === 401 || status === 403)
      return { route: { ...base, status, skipReason: 'auth-required' }, finalUrl };
    if (status >= 400) return { route: { ...base, status, skipReason: `http-${status}` }, finalUrl };
    await tracker.quiet(300, 3000);
    const facts = await page.evaluate(collectPageFacts, 6);
    const textHash = await page.evaluate(textDigest);
    const { text } = await page.evaluate(readPageText);
    await Promise.allSettled(bodies);
    const finalCanonical = normalizeUrl(finalUrl, finalUrl, { hashRouting: o.scope.hashRouting })?.canonical;
    return {
      route: {
        ...base,
        status,
        title: facts.title.slice(0, 120),
        anchors: facts.anchors,
        signals: facts.signals,
        structureHash: structureHash(facts.tokens),
        layout: facts.layout,
        textHash,
        textSimhash: simhash64(wordsOf(text)),
        textSample: text.slice(0, 300),
        simhash: simhash64(facts.tokens),
        media: facts.media,
        crossOriginSheets: facts.crossOriginSheets,
        ...(finalCanonical && finalCanonical !== item.canonical ? { duplicateOf: finalCanonical } : {}),
      },
      facts,
      finalUrl,
    };
  } catch (e) {
    return {
      route: { ...base, skipReason: /ERR_BLOCKED_BY_CLIENT/.test(String(e)) ? 'blocked' : 'nav-failed' },
      finalUrl: item.fetchUrl,
    };
  } finally {
    await page.close().catch(() => {});
  }
}

/** Final templates, sample limits, exact-structure and redirect duplicates, then the page budget. */
function finalize(
  results: DiscoveredRoute[],
  o: DiscoverOptions,
  notFound: NotFoundFingerprint[],
  linked: Set<string>,
  startCanonical: string,
  note: (c: CoverageRow) => void,
  clickEdges: ClickEdge[],
): DiscoveredRoute[] {
  results.sort((a, b) => a.ord - b.ord);
  const startText = results.find((r) => r.canonical === startCanonical)?.textHash;
  const hrefs = new Map<string, string | undefined>();
  const target = (href: string) => {
    if (!hrefs.has(href))
      hrefs.set(href, normalizeUrl(href, href, { hashRouting: o.scope.hashRouting })?.canonical);
    return hrefs.get(href);
  };
  const inMenu = (region: string) => region === 'nav' || region === 'header';
  const menu = menuPages([
    ...results.flatMap((r) =>
      (r.anchors ?? []).flatMap((a) => {
        const to = inMenu(a.region) ? target(a.href) : undefined;
        return to ? [{ from: r.canonical, to }] : [];
      }),
    ),
    ...clickEdges.filter((e) => inMenu(e.region)),
  ]);
  const templates = groupPages(
    results.map((r) => ({
      url: r.canonical,
      menu: menu.has(r.canonical),
      ...(r.layout ? { layout: r.layout } : {}),
    })),
    o.templateFanout,
    o.oneOf,
  );
  const byTemplate = new Map<string, number>();
  const byStructure = new Map<string, { canonical: string; template: string }>();
  const byText = new Map<string, string>();
  const canonicals = new Set(results.filter((r) => !r.skipReason && !r.duplicateOf).map((r) => r.canonical));
  let kept = 0;
  const mapped = results.map((r) => {
    const template = templates.get(r.canonical) ?? r.template;
    const out: DiscoveredRoute = { ...r, template };
    if (out.skipReason) return out;
    // A page that only shows the site's "not found" look is not a screen (the 404 screen itself is kept once).
    // An address read from the site's scripts is only a guess.
    const known = out.source !== 'mined' && out.source !== 'framework';
    if (out.canonical !== startCanonical && out.source !== '404' && isSoft404(out, notFound, known)) {
      const path = new URL(out.canonical).pathname;
      note({ key: `soft404:${path}`, label: path, status: 'skipped', reason: 'soft-404', detail: null });
      return {
        ...out,
        skipReason: 'soft-404',
        ...(startText && out.textHash === startText ? { duplicateOf: startCanonical } : {}),
      };
    }
    if (out.duplicateOf && canonicals.has(out.duplicateOf))
      return { ...out, skipReason: 'redirect-duplicate' };
    // A hash link that showed the same text as a page already kept did not switch views (e.g. `#home`).
    if (new URL(out.canonical).hash && out.textHash) {
      const same = byText.get(out.textHash);
      if (same) return { ...out, skipReason: 'same-view', duplicateOf: same };
    }
    const n = byTemplate.get(template) ?? 0;
    if (n >= o.samplesPerTemplate)
      return {
        ...out,
        skipReason: 'template-sample-limit',
        duplicateOf: firstOfTemplate(results, templates, template),
      };
    byTemplate.set(template, n + 1);
    // Opt-in: same tag skeleton across *different* templates. Off by default because pages built from the
    // same sections (About, Careers) share a skeleton yet look different in Figma.
    if (o.structureDedupe && out.structureHash) {
      const first = byStructure.get(out.structureHash);
      if (first && first.template !== template)
        return { ...out, skipReason: 'same-structure', duplicateOf: first.canonical };
      if (!first) byStructure.set(out.structureHash, { canonical: out.canonical, template });
    }
    if (kept >= o.maxPages) return { ...out, skipReason: 'max-pages' };
    kept++;
    if (out.textHash && !byText.has(out.textHash)) byText.set(out.textHash, out.canonical);
    return out;
  });
  // How each route is reached: the shortest known path (the first page that led to it, then its own path).
  const by = new Map(mapped.map((r) => [r.canonical, r]));
  const chain = (c: string, depth = 0): ViaStep[] => {
    const r = by.get(c);
    if (!r?.parent || depth > 30) return [];
    return [...chain(r.parent, depth + 1), { route: r.parent, ...(r.click ? { click: r.click } : {}) }];
  };
  return mapped.map((r) => ({
    ...r,
    ...(r.source === 'start' ? {} : { via: chain(r.canonical) }),
    hidden: !linked.has(r.canonical) && !['start', 'manifest', '404'].includes(r.source),
  }));
}

function firstOfTemplate(
  results: DiscoveredRoute[],
  templates: Map<string, string>,
  t: string,
): string | undefined {
  return results.find((r) => !r.skipReason && templates.get(r.canonical) === t)?.canonical;
}
