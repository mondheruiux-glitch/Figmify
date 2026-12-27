import picomatch from 'picomatch';
import type { BrowserContext, Page } from 'playwright';
import type { RunConfig } from '../config/schema.js';
import {
  blankHiddenImages,
  blockRect,
  imageDiff,
  isolateBlock,
  listImages,
  markDenseBlocks,
  replaceWithImage,
  resizeImage,
  swapImages,
  restoreBlock,
} from './page-lighten.js';

/** Each level flattens smaller blocks and keeps less image detail. Level 0 is the default. */
export const LEVELS = [
  { minNodes: 300, maxScale: 2, quality: 0.85, maxSide: 4096 },
  { minNodes: 120, maxScale: 1, quality: 0.75, maxSide: 2560 },
  { minNodes: 60, maxScale: 1, quality: 0.6, maxSide: 1600 },
] as const;

/** Uploads under this size that time out are not a size problem. */
const SIZE_TIMEOUT_BYTES = 8_000_000;
/** Image files smaller than this are not worth fetching again. */
const MIN_IMAGE_BYTES = 150_000;

/** The level to use next time, after a failure: one higher only when the failure was about size. */
export function nextLevel(level: number, err: { code: string; message: string }): number {
  const bytes = Number(/\((\d+) bytes\)/.exec(err.message)?.[1] ?? 0);
  const size =
    err.code === 'LMC-CAP-006' ||
    err.code === 'LMC-CAP-003' ||
    // A very tall page can spend the whole wait being read, before any byte is sent.
    (err.code === 'LMC-CAP-002' && err.message.includes('upload to start')) ||
    (err.code === 'LMC-CAP-002' && bytes > SIZE_TIMEOUT_BYTES);
  return size ? Math.min(level + 1, LEVELS.length - 1) : level;
}

/** Share of the block's region that may differ after flattening before the block is put back. */
const MAX_VISUAL_DIFF = 0.005;

const dataUrl = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;

/**
 * Turns one marked block into an image of just that block, then compares the page region before and after.
 * If it looks different (hidden animation state, content outside the block, ...) the block is put back.
 */
async function flattenBlock(page: Page, i: number): Promise<boolean> {
  const rect = await page.evaluate(blockRect, { i }).catch(() => null);
  if (!rect) return false;
  const clip = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  try {
    const before = await page.screenshot({ clip, fullPage: true, timeout: 10_000 });
    const again = await page.screenshot({ clip, fullPage: true, timeout: 10_000 });
    await page.evaluate(isolateBlock, { i, on: true });
    let own: Buffer;
    try {
      own = await page.screenshot({ clip, fullPage: true, omitBackground: true, timeout: 10_000 });
    } finally {
      await page.evaluate(isolateBlock, { i, on: false }).catch(() => {});
    }
    const ok = await page.evaluate(replaceWithImage, {
      i,
      dataUrl: dataUrl(own),
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    });
    if (!ok) return false;
    const after = await page.screenshot({ clip, fullPage: true, timeout: 10_000 });
    const diff = await page.evaluate(imageDiff, {
      a: dataUrl(before),
      b: dataUrl(after),
      ref: dataUrl(again),
    });
    if (diff <= MAX_VISUAL_DIFF) return true;
    await page.evaluate(restoreBlock, { i });
    return false;
  } catch {
    await page.evaluate(restoreBlock, { i }).catch(() => {});
    return false;
  }
}

export interface LightenOptions {
  enabled: boolean;
  flatten: boolean;
  images: boolean;
}

export function lightenOptionsFor(c: RunConfig, url: string): LightenOptions {
  const path = new URL(url).pathname;
  const ov = Object.entries(c.routeOverrides).find(([glob]) => picomatch(glob)(path))?.[1]?.lighten;
  return {
    enabled: c.lighten.enabled,
    flatten: ov?.flatten ?? c.lighten.flatten,
    images: ov?.images ?? c.lighten.images,
  };
}

export interface LightenReport {
  level: number;
  flattened: number;
  flattenedNodes: number;
  /** Blocks put back because the page looked different without them. */
  reverted: number;
  images: number;
  /** Images with no box, emptied so that their files are not sent. */
  hiddenBlanked: number;
  savedBytes: number;
  ms: number;
}

/**
 * Makes the page lighter for Figma's capture script without changing how it looks.
 * Runs after the page is ready and its screen facts are collected, right before the capture.
 */
export async function lighten(
  page: Page,
  ctx: BrowserContext,
  o: { flatten: boolean; images: boolean; dpr: number },
  level: number,
): Promise<LightenReport> {
  const L = LEVELS[Math.max(0, Math.min(level, LEVELS.length - 1))]!;
  const t0 = Date.now();
  const r: LightenReport = {
    level,
    flattened: 0,
    flattenedNodes: 0,
    reverted: 0,
    images: 0,
    hiddenBlanked: 0,
    savedBytes: 0,
    ms: 0,
  };
  if (o.flatten) {
    const blocks = await page
      .evaluate(markDenseBlocks, { minNodes: L.minNodes, maxText: 0, maxBlocks: 20 })
      .catch(() => []);
    for (const b of blocks) {
      if (await flattenBlock(page, b.i)) {
        r.flattened++;
        r.flattenedNodes += b.nodes;
      } else r.reverted++;
    }
  }
  if (o.images) {
    r.hiddenBlanked = await page.evaluate(blankHiddenImages).catch(() => 0);
    const maxScale = L.maxScale * o.dpr;
    const list = await page.evaluate(listImages, { maxScale }).catch(() => []);
    // The capture sends a file once however often the page shows it. Keep it so: one smaller copy, large enough
    // for the largest use, at an address of its own that only this page can load. Inlined as a data URL it would
    // be sent again for every use, which can weigh more than the original.
    const uses = new Map<string, typeof list>();
    for (const x of list) uses.set(x.url, [...(uses.get(x.url) ?? []), x]);
    for (const [url, same] of uses) {
      // Same cookies as the page; GET only, for files the page already shows.
      const res = await ctx.request.get(url, { timeout: 15_000 }).catch(() => null);
      if (!res?.ok()) continue;
      const body = await res.body().catch(() => null);
      if (!body || body.length < MIN_IMAGE_BYTES) continue;
      const type = res.headers()['content-type'] ?? 'image/png';
      if (!type.startsWith('image/') || type.includes('svg') || type.includes('gif')) continue;
      const b64 = body.toString('base64');
      const small = await page
        .evaluate(resizeImage, {
          w: Math.max(...same.map((x) => x.w)),
          h: Math.max(...same.map((x) => x.h)),
          b64,
          type,
          maxScale,
          quality: L.quality,
          maxSide: L.maxSide,
        })
        .catch(() => null);
      if (!small) continue;
      const own = new URL(url);
      own.hash = '';
      own.searchParams.set('lmcap-small', String(level));
      const [head, data] = small.split(',') as [string, string];
      await page.route(own.href, (route) =>
        route.fulfill({
          body: Buffer.from(data, 'base64'),
          contentType: head.slice('data:'.length, head.indexOf(';')),
          headers: { 'access-control-allow-origin': '*' },
        }),
      );
      const at = same.map((x) => ({ i: x.i, kind: x.kind }));
      r.images += await page.evaluate(swapImages, { at, url: own.href, from: url }).catch(() => 0);
      r.savedBytes += Math.max(0, b64.length - data.length);
    }
  }
  r.ms = Date.now() - t0;
  return r;
}
