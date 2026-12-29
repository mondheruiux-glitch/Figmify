import { z } from 'zod';
import { FILE_KEY_RE } from './figma-url.js';
import { ViewportSchema } from './viewports.js';

/** Consent banners and chat widgets: hidden with CSS, never clicked. */
export const DEFAULT_HIDE_SELECTORS = [
  '#onetrust-consent-sdk',
  '#onetrust-banner-sdk',
  '#CybotCookiebotDialog',
  '#usercentrics-root',
  '#didomi-host',
  '.fc-consent-root',
  '#truste-consent-track',
  '.cc-window',
  '.cky-consent-container',
  '#cookie-banner',
  '#cookie-consent',
  '#cookies-banner',
  '[data-cookie-banner]',
  '#intercom-container',
  '.intercom-lightweight-app',
  '#hubspot-messages-iframe-container',
  '#crisp-chatbox',
  '.drift-frame-controller',
  '#launcher[title*="chat" i]',
];

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

export const ReadySchema = z.object({
  maxTotalMs: int(1000, 120_000, 15_000),
  networkQuietMs: int(100, 5000, 500),
  networkMaxMs: int(500, 60_000, 5000),
  fontsMaxMs: int(0, 30_000, 3000),
  imagesMaxMs: int(0, 60_000, 5000),
  stabilityMs: int(50, 5000, 300),
  stabilityMaxMs: int(0, 30_000, 3000),
  selectorMaxMs: int(0, 60_000, 10_000),
  scrollForLazy: z.boolean().default(true),
  placeholderMinPx: int(50, 2000, 200),
  placeholderMaxMs: int(0, 30_000, 6000),
  contentQuietMs: int(200, 10_000, 2000),
  captureRecheckMs: int(0, 10_000, 3000),
  forceIntersecting: z.boolean().default(true),
  revealHidden: z.boolean().default(true),
});
export type ReadyConfig = z.infer<typeof ReadySchema>;

export const RunConfigSchema = z.object({
  startUrl: z.url({ protocol: /^https?$/ }),
  authorized: z.literal(true),
  figma: z.object({
    fileKey: z.string().regex(FILE_KEY_RE),
    fileUrl: z.url(),
    captureParent: z.enum(['section', 'page']).default('section'),
  }),
  viewports: z.array(ViewportSchema).min(1),
  scope: z
    .object({
      extraOrigins: z.array(z.url()).default([]),
      pathPrefixes: z.array(z.string().startsWith('/')).default([]),
      include: z.array(z.string()).default([]),
      exclude: z.array(z.string()).default([]),
      // 'auto': keep #view and #/view links as routes; in-page anchors (#id that exists) are dropped in the page.
      hashRouting: z.union([z.boolean(), z.literal('auto')]).default('auto'),
      respectRobots: z.boolean().default(true),
    })
    .prefault({}),
  discovery: z
    .object({
      maxPages: int(1, 2000, 50),
      maxDepth: int(0, 20, 3),
      /** Pages kept of each kind that repeats with other content (blog posts, products). */
      samplesPerTemplate: int(1, 2000, 1),
      /** Address patterns whose pages are one kind, for groups lmcap cannot see itself (`/city-*`). */
      oneOf: z.array(z.string().startsWith('/')).default([]),
      templateFanout: int(2, 1000, 8),
      useSitemap: z.boolean().default(true),
      concurrency: int(1, 8, 4),
      politeDelayMs: int(0, 10_000, 0),
      extraRoutes: z.array(z.string()).default([]),
      structureDedupe: z.boolean().default(false),
      /** Read the site's own scripts for route tables (router configs, framework manifests). */
      mineRoutes: z.boolean().default(true),
      /** Find the site's "not found" look, so pages that only render it are not kept. */
      soft404: z.boolean().default(true),
      /** Click controls that are not links (in throwaway browser contexts) to find screens behind them. */
      clickProbe: z
        .object({
          enabled: z.boolean().default(false),
          workers: int(1, 8, 4),
          maxPerPage: int(1, 200, 40),
          maxTotal: int(1, 5000, 2000),
          /** The search goes on after this only while it still finds screens. */
          steadyMs: int(1000, 3_600_000, 240_000),
          /** The end, whatever it finds. */
          timeBudgetMs: int(1000, 3_600_000, 900_000),
        })
        .prefault({}),
    })
    .prefault({}),
  ready: ReadySchema.prefault({}),
  readySelectors: z.record(z.string(), z.string()).default({}),
  routeOverrides: z
    .record(
      z.string(),
      z.object({
        ready: ReadySchema.partial().optional(),
        freeze: z.boolean().optional(),
        scrollForLazy: z.boolean().optional(),
        hideSelectors: z.array(z.string()).optional(),
        maxPageHeight: z.number().int().optional(),
        deviceScaleFactor: z.number().min(1).max(3).optional(),
        lighten: z.object({ flatten: z.boolean().optional(), images: z.boolean().optional() }).optional(),
      }),
    )
    .default({}),
  /** Makes heavy pages light enough to upload: dense decorative blocks become images, big images shrink. */
  lighten: z
    .object({
      enabled: z.boolean().default(true),
      flatten: z.boolean().default(true),
      images: z.boolean().default(true),
    })
    .prefault({}),
  hideSelectors: z.array(z.string()).default(DEFAULT_HIDE_SELECTORS),
  maskSelectors: z.array(z.string()).default([]),
  maxPageHeight: int(1000, 100_000, 16_000),
  guard: z
    .object({
      mutationGuard: z.enum(['strict', 'graphql-read']).default('graphql-read'),
      allowPost: z.array(z.string()).default([]),
      blockTrackers: z.boolean().default(true),
    })
    .prefault({}),
  auth: z
    .object({
      storageStatePath: z.string(),
      loginUrlPattern: z.string().optional(),
      loggedOutSelector: z.string().optional(),
    })
    .optional(),
  responsive: z
    .object({
      dedupe: z.enum(['off', 'verify']).default('verify'),
      similarity: z.number().min(0.5).max(1).default(0.97),
      protect: z.array(z.string()).default(['desktop', 'mobile']),
    })
    .prefault({}),
  interactions: z
    .object({
      auto: z.boolean().default(false),
      manifestPath: z.string().optional(),
      maxStatesPerRoute: int(0, 20, 4),
      viewports: z.array(z.string()).default(['desktop', 'mobile']),
    })
    .prefault({}),
  organize: z
    .object({
      layout: z.enum(['auto', 'single', 'per-area']).default('auto'),
      singlePageMax: int(1, 1000, 60),
      specCards: z.boolean().default(true),
      annotations: z.boolean().default(true),
      hotspots: z.boolean().default(true),
      flows: z.boolean().default(true),
      thumbnails: z.boolean().default(true),
      markReady: z.boolean().default(false),
      maxAreas: int(2, 20, 9),
      maxFlows: int(0, 20, 12),
      maxFlowSteps: int(2, 12, 8),
    })
    .prefault({}),
  design: z
    .object({
      tokens: z.boolean().default(false),
      components: z.boolean().default(false),
      swap: z.boolean().default(false),
      minRepeats: int(2, 50, 3),
      maxColors: int(4, 64, 48),
      maxTextStyles: int(2, 40, 28),
      maxSpacing: int(2, 24, 12),
      maxRadii: int(1, 12, 6),
      maxShadows: int(0, 8, 4),
      maxComponents: int(1, 80, 40),
      kit: z.boolean().default(false),
      kitStates: z.array(z.enum(['hover', 'focus', 'pressed'])).default(['hover', 'focus', 'pressed']),
      maxKitSets: int(1, 60, 40),
      icons: z.boolean().default(false),
    })
    .prefault({}),
  run: z
    .object({
      batchSize: int(1, 12, 12),
      maxAttempts: int(1, 5, 3),
      navTimeoutMs: int(1000, 120_000, 30_000),
      captureTimeoutMs: int(5000, 300_000, 120_000),
      maxUploadBytes: int(1_000_000, 52_428_800, 20_000_000),
      uploadFloorBps: int(10_000, 100_000_000, 150_000),
      prepareConcurrency: int(1, 6, 2),
      captureConcurrency: int(1, 3, 1),
      headed: z.boolean().default(false),
    })
    .prefault({}),
});
export type RunConfig = z.infer<typeof RunConfigSchema>;
export type DesignConfig = RunConfig['design'];
