import type { BrowserPool } from '../browser/pool.js';
import { NetworkTracker } from '../browser/network-tracker.js';
import { FREEZE_CSS } from '../capture/freeze.js';
import type { RunConfig } from '../config/schema.js';
import type { DiscoveredRoute } from '../discover/crawler.js';
import { createLimiter } from '../util.js';
import { dedupeCandidates, extractWidthThresholds, mediaConditionsFromCss } from './breakpoints.js';
import { layoutSignature, similarity } from './signature.js';

export interface ResponsiveSkip {
  routeCanonical: string;
  drop: string;
  keep: string;
  similarity: number;
}

export async function planResponsive(
  pool: BrowserPool,
  routes: DiscoveredRoute[],
  config: RunConfig,
  o: { cssFetch?: (url: string) => Promise<string> } = {},
): Promise<{ skips: ResponsiveSkip[]; thresholds: Map<string, number[]>; loads: number }> {
  const skips: ResponsiveSkip[] = [];
  const thresholds = new Map<string, number[]>();
  if (config.responsive.dedupe === 'off' || config.viewports.length < 2)
    return { skips, thresholds, loads: 0 };
  const vps = new Map(config.viewports.map((v) => [v.id, v]));
  const cssCache = new Map<string, Promise<string[]>>();
  const crossOrigin = (url: string) => {
    if (!cssCache.has(url))
      cssCache.set(
        url,
        (o.cssFetch?.(url) ?? Promise.resolve('')).then(mediaConditionsFromCss).catch(() => []),
      );
    return cssCache.get(url)!;
  };
  const limit = createLimiter(config.discovery.concurrency);
  let loads = 0;

  const signatureAt = async (url: string, vpId: string) => {
    const page = await pool.newPage(vps.get(vpId)!, 'discover');
    const tracker = new NetworkTracker(page);
    try {
      loads++;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.run.navTimeoutMs });
      await page.addStyleTag({ content: FREEZE_CSS });
      await tracker.quiet(300, 3000);
      return await page.evaluate(layoutSignature, 8);
    } finally {
      await page.close().catch(() => {});
    }
  };

  await Promise.all(
    routes
      .filter((r) => !r.skipReason)
      .map((r) =>
        limit(async () => {
          const conds = [
            ...(r.media ?? []),
            ...(await Promise.all((r.crossOriginSheets ?? []).map(crossOrigin))).flat(),
          ];
          const t = extractWidthThresholds(conds);
          thresholds.set(r.canonical, t);
          const pairs = dedupeCandidates(config.viewports, t, config.responsive.protect);
          const cache = new Map<string, Promise<string[]>>();
          const sig = (vpId: string) => {
            if (!cache.has(vpId)) cache.set(vpId, signatureAt(r.fetchUrl, vpId));
            return cache.get(vpId)!;
          };
          for (const pair of pairs) {
            try {
              const s = similarity(await sig(pair.keep), await sig(pair.drop));
              if (s >= config.responsive.similarity)
                skips.push({
                  routeCanonical: r.canonical,
                  drop: pair.drop,
                  keep: pair.keep,
                  similarity: Number(s.toFixed(3)),
                });
            } catch {
              /* when in doubt, capture both */
            }
          }
        }),
      ),
  );
  return { skips, thresholds, loads };
}
