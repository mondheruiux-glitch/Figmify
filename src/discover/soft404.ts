import { NetworkTracker } from '../browser/network-tracker.js';
import type { BrowserPool } from '../browser/pool.js';
import type { Viewport } from '../config/viewports.js';
import { normalizeUrl } from '../url/normalize.js';
import { inScope, type Scope } from '../url/scope.js';
import { hamming, simhash64 } from './fingerprint.js';
import { readPageText } from './page-text.js';
import { textDigest } from './text-digest.js';

/** What a site shows for an address that does not exist. */
export interface NotFoundFingerprint {
  /** The random address that was asked for. */
  url: string;
  status: number;
  finalCanonical: string;
  textHash: string;
  simhash: string;
  text: string;
  h1: string;
}

export const NOT_FOUND_PHRASE =
  /not found|\b404\b|doesn['’]?t exist|does not exist|no longer available|can['’]?t be found|couldn['’]?t find|page (?:is )?missing/i;

/** Words of a text, capped, for the text fingerprint. */
export const wordsOf = (text: string): string[] =>
  text
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 600);

/** Two random addresses: one at the site's top, one under the first folder of the start page. */
export function randomPaths(startUrl: string, rand: () => string): string[] {
  const u = new URL(startUrl);
  const first = u.pathname.split('/').filter(Boolean)[0];
  const top = `/__lmcap-${rand()}`;
  return first ? [top, `/${first}/__lmcap-${rand()}`] : [top];
}

export async function fingerprintNotFound(
  pool: BrowserPool,
  o: {
    startUrl: string;
    scope: Scope;
    viewport: Viewport;
    navTimeoutMs: number;
    robotsAllow?: (path: string) => boolean;
  },
  rand: () => string,
): Promise<NotFoundFingerprint[]> {
  const origin = new URL(o.startUrl).origin;
  const out: NotFoundFingerprint[] = [];
  for (const path of randomPaths(o.startUrl, rand)) {
    if (o.robotsAllow && !o.robotsAllow(path)) continue;
    const url = origin + path;
    const page = await pool.newPage(o.viewport, 'discover');
    const tracker = new NetworkTracker(page);
    try {
      const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: o.navTimeoutMs });
      const finalUrl = page.url();
      if (!inScope(finalUrl, o.scope)) continue;
      await tracker.quiet(300, 3000);
      const { text, h1 } = await page.evaluate(readPageText);
      out.push({
        url,
        status: resp?.status() ?? 0,
        finalCanonical:
          normalizeUrl(finalUrl, finalUrl, { hashRouting: o.scope.hashRouting })?.canonical ?? finalUrl,
        textHash: await page.evaluate(textDigest),
        simhash: simhash64(wordsOf(text)),
        text: text.slice(0, 300),
        h1,
      });
    } catch {
      /* a site that will not answer here is not a reason to stop discovery */
    } finally {
      await page.close().catch(() => {});
    }
  }
  return out;
}

export interface Soft404Subject {
  textHash?: string;
  textSimhash?: string;
  textSample?: string;
}

/**
 * Whether a page only shows the site's "not found" look. Its text decides (a thin real page can share a
 * 404 page's layout): the same text digest, or a text fingerprint within 3 bits plus a not-found phrase
 * (a standard one, or the fingerprint's own heading).
 *
 * `known`: the site itself leads to this page. An empty "not found" page says nothing about it: it can be a page that
 * loads slowly or holds only pictures, and must not disappear without a word.
 */
export function isSoft404(page: Soft404Subject, fps: NotFoundFingerprint[], known = false): boolean {
  for (const fp of fps) {
    if (known && wordsOf(fp.text).length < 3 && !NOT_FOUND_PHRASE.test(fp.text)) continue;
    if (page.textHash && page.textHash === fp.textHash) return true;
    if (page.textSimhash && page.textSample !== undefined && hamming(page.textSimhash, fp.simhash) <= 3) {
      const phrase =
        NOT_FOUND_PHRASE.test(page.textSample) || (fp.h1.length >= 4 && page.textSample.includes(fp.h1));
      if (phrase) return true;
    }
  }
  return false;
}
