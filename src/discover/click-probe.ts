import type { BrowserContext, Page } from 'playwright';
import type { BrowserPool, StorageState } from '../browser/pool.js';
import { NetworkTracker } from '../browser/network-tracker.js';
import type { Viewport } from '../config/viewports.js';
import { waitDomSettled } from '../interactions/page-settle.js';
import type { Locator } from '../interactions/manifest.js';
import { armPage, disarmPage, heldBack } from '../browser/hands-off.js';
import { classifyControl, unknownLanguage } from '../interactions/safety.js';
import { log } from '../log.js';
import { normalizeUrl } from '../url/normalize.js';
import { classifyUrl, inScope, type Scope } from '../url/scope.js';
import { sha256 } from '../util.js';
import { hamming, simhash64 } from './fingerprint.js';
import { collectClickables, overlayOpen, readMainWords, type Clickable } from './page-clickables.js';
import { installHistoryHook } from './page-history.js';

/** A click that changed the page's text this much, and moved its text fingerprint this far, shows another view. */
export const VIEW_MIN_CHANGED = 0.3;
export const VIEW_MIN_BITS = 12;
/** Fresh browser context after this many clicks, so one page's side effects never pile up. */
const CLICKS_PER_CONTEXT = 10;

export interface ProbeOptions {
  vp: Viewport;
  scope: Scope;
  robotsAllow?: (path: string) => boolean;
  /** Storage the run holds (saved login or demo session). Every probe context starts from a copy of it. */
  snapshot: StorageState;
  maxPerPage: number;
  /** A click is only made while this returns true; it counts the click. */
  takeClick: () => boolean;
  deadline: number;
  navTimeoutMs: number;
  /** `region|label` of controls already probed on another page (shared header, nav, footer). */
  chromeSeen: Set<string>;
  /** Mobile pass: labels already probed at desktop are not clicked again. */
  skipLabels?: Set<string>;
  /** A screen a click led to: its address, or a hash of what the page showed. */
  onScreen?: (key: string) => void;
  onClick?: (e: { outcome: Outcome; ms: number }) => void;
}

export type Outcome = 'route' | 'view' | 'overlay' | 'nothing' | 'failed' | 'unsafe';

export interface ProbedRoute {
  canonical: string;
  fetchUrl: string;
  click: { key: string; label: string };
  region: Clickable['region'];
}
export interface ProbedView {
  kind: 'view' | 'overlay';
  label: string;
  locator: Locator;
  textHash: string;
}
export interface ProbeResult {
  routes: ProbedRoute[];
  views: ProbedView[];
  /** Addresses a click led to that lmcap will not visit, with the reason (`unsafe`, `robots`, …). */
  rejected: Array<{ url: string; reason: string; label: string }>;
  clicked: number;
  /** Controls left unclicked because the budget ended. */
  budgetLeft: number;
  /** Labels of the controls clicked, for the mobile pass. */
  labels: string[];
  /** Set when the page is in a language lmcap has no words for, so only tabs and menus were pressed. */
  unknownLang?: string;
}

const sig = (words: string[]) => words.join(' ');

export function changedFraction(a: string[], b: string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  let diff = 0;
  for (const w of A) if (!B.has(w)) diff++;
  for (const w of B) if (!A.has(w)) diff++;
  const union = new Set([...A, ...B]).size;
  return union === 0 ? 0 : diff / union;
}

export function locatorFor(c: Pick<Clickable, 'role' | 'label' | 'key'>): Locator {
  if (c.role && ['button', 'link', 'tab', 'menuitem', 'option'].includes(c.role) && c.label)
    return { role: c.role, name: c.label, exact: true };
  return { css: c.key };
}

/** Clicks that are never made: destructive or form-submitting names (Plan 2's rule), and anything unnamed. */
export function clickableIsSafe(c: Clickable): boolean {
  return classifyControl({
    kind: 'disclosure',
    tag: c.tag,
    role: c.role,
    name: c.label,
    type: c.type,
    href: null,
    inForm: c.inForm,
    testId: c.testId,
    lang: c.lang,
  }).safe;
}

interface Live {
  ctx: BrowserContext;
  page: Page;
  tracker: NetworkTracker;
  docNavs: string[];
  /** Where the page is when it is untouched (after redirects). */
  home: string;
}

export async function probePage(pool: BrowserPool, url: string, o: ProbeOptions): Promise<ProbeResult> {
  const result: ProbeResult = { routes: [], views: [], rejected: [], clicked: 0, budgetLeft: 0, labels: [] };
  const baseCanonical = normalizeUrl(url, url, { hashRouting: o.scope.hashRouting })?.canonical ?? url;
  let live: Live | undefined;

  const open = async (): Promise<Live> => {
    const ctx = await pool.throwawayContext(o.vp, 'discover', o.snapshot);
    await ctx.addInitScript({ content: `(${installHistoryHook.toString()})();` });
    const page = await ctx.newPage();
    // Popups and new tabs are closed at once; dialogs (alert, confirm) are dismissed.
    ctx.on('page', (p) => void p.close().catch(() => {}));
    page.on('dialog', (d) => void d.dismiss().catch(() => {}));
    const tracker = new NetworkTracker(page);
    const docNavs: string[] = [];
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: o.navTimeoutMs });
    const home = page.url();
    await tracker.quiet(300, 3000);
    await page.evaluate(waitDomSettled, { quietMs: 200, maxMs: 1500 }).catch(() => undefined);
    // From here on a document navigation is learned and aborted: the probe never leaves its page.
    await page.route(
      () => true,
      (route, req) => {
        if (
          req.isNavigationRequest() &&
          req.frame() === page.mainFrame() &&
          req.resourceType() === 'document'
        ) {
          if (req.url() === url || req.url() === home) return route.fallback();
          docNavs.push(req.url());
          return route.abort('aborted');
        }
        return route.fallback();
      },
    );
    return { ctx, page, tracker, docNavs, home };
  };
  const close = async () => {
    await live?.ctx.close().catch(() => {});
    live = undefined;
  };
  const settle = async (l: Live) => {
    await l.tracker.quiet(250, 1500);
    await l.page.evaluate(waitDomSettled, { quietMs: 150, maxMs: 1200 }).catch(() => undefined);
  };

  try {
    live = await open();
    const baseWords = await live.page.evaluate(readMainWords);
    const baseSig = sig(baseWords);
    const all = await live.page.evaluate(collectClickables, o.maxPerPage * 3);
    const queue: Clickable[] = [];
    const foreign = unknownLanguage(all[0]?.lang);
    if (foreign) result.unknownLang = foreign;
    for (const c of all) {
      const chrome = `${c.region}|${c.label}`;
      if (c.explorer) continue; // the state explorer already opens these
      if (o.skipLabels?.has(c.label)) continue;
      if (!clickableIsSafe(c)) continue;
      if (['header', 'nav', 'footer'].includes(c.region)) {
        if (o.chromeSeen.has(chrome)) continue;
        o.chromeSeen.add(chrome);
      }
      queue.push(c);
    }
    const todo = queue.slice(0, o.maxPerPage);
    const viewHashes = new Set<string>([sha256(baseSig)]);
    let sinceFresh = 0;

    for (let n = 0; n < todo.length; n++) {
      const c = todo[n]!;
      if (Date.now() > o.deadline || !o.takeClick()) {
        result.budgetLeft = todo.length - n;
        break;
      }
      if (sinceFresh >= CLICKS_PER_CONTEXT) {
        await close();
        live = await open();
        sinceFresh = 0;
      }
      const l = live!;
      const t0 = Date.now();
      let outcome: Outcome = 'nothing';
      try {
        l.docNavs.length = 0;
        await l.page.evaluate(() => {
          (window as unknown as { __lmcapNav: unknown[] }).__lmcapNav = [];
        });
        const beforeUrl = l.page.url();
        await armPage(l.page);
        await l.page.locator(c.key).first().click({ timeout: 1500, noWaitAfter: true });
        await settle(l);
        sinceFresh++;
        result.clicked++;
        const held = heldBack(l.page);
        for (const url of held) result.rejected.push({ url, reason: 'destructive', label: c.label });
        result.labels.push(c.label);

        const nav = await l.page.evaluate(
          () => (window as unknown as { __lmcapNav?: Array<{ url: string }> }).__lmcapNav ?? [],
        );
        const wanted = [
          ...nav.map((x) => x.url),
          ...l.docNavs,
          ...(l.page.url() !== beforeUrl ? [l.page.url()] : []),
        ];
        let led: ProbedRoute | undefined;
        for (const raw of wanted) {
          const canonical = normalizeUrl(raw, beforeUrl, { hashRouting: o.scope.hashRouting })?.canonical;
          if (!canonical || canonical === baseCanonical) continue;
          if (!inScope(raw, o.scope)) {
            result.rejected.push({ url: raw, reason: 'off-scope', label: c.label });
            continue;
          }
          const v = classifyUrl(raw, beforeUrl, o.scope, o.robotsAllow);
          if (!v.ok) {
            result.rejected.push({ url: raw, reason: v.reason, label: c.label });
            continue;
          }
          led = {
            canonical: v.canonical,
            fetchUrl: v.fetchUrl,
            click: { key: c.key, label: c.label },
            region: c.region,
          };
          break;
        }
        if (held.length && !led) {
          outcome = 'unsafe'; // what it shows without its request is not a screen
        } else if (led) {
          outcome = 'route';
          result.routes.push(led);
          o.onScreen?.(led.canonical);
        } else {
          const words = await l.page.evaluate(readMainWords);
          const overlay = await l.page.evaluate(overlayOpen);
          if (overlay) {
            outcome = 'overlay';
            const h = sha256(`overlay|${sig(words)}`);
            if (!viewHashes.has(h)) {
              viewHashes.add(h);
              o.onScreen?.(h);
              result.views.push({ kind: 'overlay', label: c.label, locator: locatorFor(c), textHash: h });
            }
          } else if (
            l.page.url() === beforeUrl &&
            changedFraction(baseWords, words) >= VIEW_MIN_CHANGED &&
            hamming(simhash64(baseWords), simhash64(words)) >= VIEW_MIN_BITS
          ) {
            outcome = 'view';
            const h = sha256(sig(words));
            if (!viewHashes.has(h)) {
              viewHashes.add(h);
              o.onScreen?.(h);
              result.views.push({ kind: 'view', label: c.label, locator: locatorFor(c), textHash: h });
            }
          }
        }
        // Put the page back: cheap steps first, a reload only when the page still differs.
        if (outcome === 'overlay') await l.page.keyboard.press('Escape').catch(() => {});
        if (l.page.url() !== l.home) {
          await l.page.evaluate(() => history.back()).catch(() => {});
          await settle(l);
        }
        const same = l.page.url() === l.home && sig(await l.page.evaluate(readMainWords)) === baseSig;
        if (!same) {
          l.docNavs.length = 0;
          disarmPage(l.page);
          await l.page.goto(url, { waitUntil: 'domcontentloaded', timeout: o.navTimeoutMs });
          await settle(l);
        }
      } catch {
        outcome = 'failed';
        // The page is in an unknown state: start over in a fresh context.
        await close();
        try {
          live = await open();
          sinceFresh = 0;
        } catch {
          break;
        }
      }
      const ms = Date.now() - t0;
      log('debug', 'probe.click', { outcome, ms });
      o.onClick?.({ outcome, ms });
    }
    if (result.budgetLeft === 0 && todo.length < queue.length) result.budgetLeft = queue.length - todo.length;
  } finally {
    await close();
  }
  return result;
}
