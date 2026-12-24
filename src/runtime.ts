import { BrowserPool } from './browser/pool.js';
import { NetworkTracker } from './browser/network-tracker.js';
import type { AssetCache } from './browser/asset-cache.js';
import { finalCheck } from './capture/complete.js';
import { lighten, lightenOptionsFor, type LightenReport } from './capture/lighten.js';
import { navigate } from './capture/navigate.js';
import type { Completeness } from './capture/page-completeness.js';
import { settle } from './capture/page-scripts.js';
import { makeReady, readyOptionsFor } from './capture/ready.js';
import type { RunConfig } from './config/schema.js';
import type { Viewport } from './config/viewports.js';
import { endpointFor, endpointPrefix, type FigmaContract } from './figma/contract.js';
import { CaptureInjector } from './figma/injector.js';
import { log } from './log.js';
import { scopeFromConfig, type Scope } from './url/scope.js';

export interface Runtime {
  config: RunConfig;
  contract: FigmaContract;
  pool: BrowserPool;
  injector: CaptureInjector;
  scope: Scope;
  close(): Promise<void>;
}

export function createRuntime(
  config: RunConfig,
  contract: FigmaContract,
  extras: { assetCache?: AssetCache } = {},
): Runtime {
  const scope = scopeFromConfig(config);
  const pool = new BrowserPool({
    headed: config.run.headed,
    navTimeoutMs: config.run.navTimeoutMs,
    actionTimeoutMs: 10_000,
    ...(config.auth ? { storageStatePath: config.auth.storageStatePath } : {}),
    ...(extras.assetCache ? { assetCache: extras.assetCache } : {}),
    ...(config.ready.forceIntersecting ? { forceIntersecting: { maxPageHeight: config.maxPageHeight } } : {}),
    guard: {
      scope,
      mutationGuard: config.guard.mutationGuard,
      allowPost: config.guard.allowPost,
      figmaEndpointPrefix: endpointPrefix(contract),
      blockTrackers: config.guard.blockTrackers,
      onBlocked: (b) => log('debug', 'request.blocked', { ...b }),
    },
  });
  return {
    config,
    contract,
    pool,
    injector: new CaptureInjector(contract),
    scope,
    close: () => pool.close(),
  };
}

export interface CaptureOneResult {
  ok: true;
  finalUrl: string;
  title: string;
  warnings: string[];
  completeness: Completeness;
  uploadBytes: number | null;
  timings: { navMs: number; readyMs: number; captureMs: number };
}

async function readyPage(rt: Runtime, url: string, vp: Viewport, level: number) {
  const page = await rt.pool.newPage(vp, 'capture');
  const tracker = new NetworkTracker(page);
  try {
    const nav = await navigate(page, url, rt.scope, {
      timeoutMs: rt.config.run.navTimeoutMs,
      ...(rt.config.auth ? { auth: rt.config.auth } : {}),
    });
    const ro = readyOptionsFor(rt.config, nav.finalUrl);
    const ready = await makeReady(page, tracker, ro);
    await page.evaluate(settle);
    const completeness = await finalCheck(page, tracker, ro);
    const lo = lightenOptionsFor(rt.config, nav.finalUrl);
    const lt = lo.enabled
      ? await lighten(page, page.context(), { ...lo, dpr: vp.deviceScaleFactor }, level)
      : null;
    return { page, nav, ready, completeness, lt };
  } catch (e) {
    await page.close().catch(() => {});
    throw e;
  }
}

export async function captureOnePage(
  rt: Runtime,
  url: string,
  vp: Viewport,
  captureId: string,
): Promise<CaptureOneResult> {
  const { page, nav, ready, completeness } = await readyPage(rt, url, vp, 0);
  try {
    const cap = await rt.injector.capture(page, captureId, {
      timeoutMs: rt.config.run.captureTimeoutMs,
      maxUploadBytes: rt.config.run.maxUploadBytes,
      uploadFloorBps: rt.config.run.uploadFloorBps,
    });
    return {
      ok: true,
      finalUrl: nav.finalUrl,
      title: (await page.title()).slice(0, 60),
      warnings: ready.warnings,
      completeness,
      uploadBytes: cap.uploadBytes,
      timings: { navMs: nav.ms, readyMs: ready.ms, captureMs: cap.ms },
    };
  } finally {
    await page.close().catch(() => {});
  }
}

export interface MeasureResult {
  bytes: number | null;
  serializeMs: number;
  lighten: LightenReport | null;
  heightPx: number;
}

/**
 * Readies and lightens a page like a real capture, then runs Figma's capture script against an
 * endpoint answered locally: nothing reaches Figma. Reports the upload size.
 */
export async function measurePage(
  rt: Runtime,
  url: string,
  vp: Viewport,
  level: number,
): Promise<MeasureResult> {
  const { page, lt } = await readyPage(rt, url, vp, level);
  try {
    const captureId = `size-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    await page.route(`${endpointFor(rt.contract, captureId)}**`, (r) =>
      r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{}',
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
    const heightPx = await page.evaluate(() => document.documentElement.scrollHeight);
    const cap = await rt.injector.capture(page, captureId, {
      timeoutMs: rt.config.run.captureTimeoutMs,
      maxUploadBytes: rt.contract.maxBytes,
    });
    return { bytes: cap.bodyBytes, serializeMs: cap.ms, lighten: lt, heightPx };
  } finally {
    await page.close().catch(() => {});
  }
}
