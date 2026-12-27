import picomatch from 'picomatch';
import type { BrowserContext, Page } from 'playwright';
import type { RunConfig } from '../config/schema.js';
import { createLimiter } from '../util.js';
import type { CachedImage, ImageCache } from './image-cache.js';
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
const FETCHES_AT_ONCE = 6;
/** A copy is made for a box rounded up to this, so that one made for a screen also serves the next. */
const BOX_STEP = 100;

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

const asBase64 = (bytes: number) => Math.ceil((bytes * 4) / 3);

/** The file at `url` when it is one worth shrinking, `null` when it is not, `undefined` when it did not arrive. */
async function fileOf(
  ctx: BrowserContext,
  url: string,
  cache: ImageCache | undefined,
): Promise<CachedImage | null | undefined> {
  const key = `file ${url}`;
  const kept = cache?.get(key);
  if (kept !== undefined) return kept;
  // Same cookies as the page; GET only, for files the page already shows.
  const res = await ctx.request.get(url, { timeout: 15_000 }).catch(() => null);
  if (!res?.ok()) return undefined;
  const body = await res.body().catch(() => null);
  if (!body) return undefined;
  const type = res.headers()['content-type'] ?? 'image/png';
  const worth =
    body.length >= MIN_IMAGE_BYTES &&
    type.startsWith('image/') &&
    !type.includes('svg') &&
    !type.includes('gif');
  const file = worth ? { body, type } : null;
  cache?.set(key, file);
  return file;
}

/** The smaller copy of the file at `url` for a box of this size, or `null` when there is none to make. */
async function copyOf(
  page: Page,
  ctx: BrowserContext,
  url: string,
  o: { w: number; h: number; level: number; dpr: number; cache?: ImageCache | undefined },
): Promise<CachedImage | null> {
  const L = LEVELS[o.level]!;
  const [w, h] = [o.w, o.h].map((v) => Math.ceil(v / BOX_STEP) * BOX_STEP) as [number, number];
  const key = `copy ${o.level} ${o.dpr} ${w}x${h} ${url}`;
  const kept = o.cache?.get(key);
  if (kept !== undefined) return kept;
  const file = await fileOf(ctx, url, o.cache);
  if (!file) return null;
  const small = await page
    .evaluate(resizeImage, {
      w,
      h,
      b64: file.body.toString('base64'),
      type: file.type,
      maxScale: L.maxScale * o.dpr,
      quality: L.quality,
      maxSide: L.maxSide,
    })
    // A page that could not do it now says nothing about the next one.
    .catch(() => undefined);
  if (small === undefined) return null;
  let copy: CachedImage | null = null;
  if (small) {
    const [head, data] = small.split(',') as [string, string];
    const body = Buffer.from(data, 'base64');
    copy = {
      body,
      type: head.slice('data:'.length, head.indexOf(';')),
      saved: Math.max(0, asBase64(file.body.length) - data.length),
    };
  }
  o.cache?.set(key, copy);
  return copy;
}

/**
 * Makes the page lighter for Figma's capture script without changing how it looks.
 * Runs after the page is ready and its screen facts are collected, right before the capture.
 */
export async function lighten(
  page: Page,
  ctx: BrowserContext,
  o: { flatten: boolean; images: boolean; dpr: number; cache?: ImageCache },
  level: number,
): Promise<LightenReport> {
  const at = Math.max(0, Math.min(level, LEVELS.length - 1));
  const L = LEVELS[at]!;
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
    const list = await page.evaluate(listImages, { maxScale: L.maxScale * o.dpr }).catch(() => []);
    // The capture sends a file once however often the page shows it. Keep it so: one smaller copy, large enough
    // for the largest use, at an address of its own that only this page can load. Inlined as a data URL it would
    // be sent again for every use, which can weigh more than the original.
    const uses = new Map<string, typeof list>();
    for (const x of list) uses.set(x.url, [...(uses.get(x.url) ?? []), x]);
    const limit = createLimiter(FETCHES_AT_ONCE);
    const shrink = async ([url, same]: [string, typeof list]) => {
      const copy = await copyOf(page, ctx, url, {
        w: Math.max(...same.map((x) => x.w)),
        h: Math.max(...same.map((x) => x.h)),
        level: at,
        dpr: o.dpr,
        cache: o.cache,
      });
      if (!copy) return;
      const own = new URL(url);
      own.hash = '';
      own.searchParams.set('lmcap-small', String(level));
      await page.route(own.href, (route) =>
        route.fulfill({
          body: copy.body,
          contentType: copy.type,
          headers: { 'access-control-allow-origin': '*' },
        }),
      );
      const places = same.map((x) => ({ i: x.i, kind: x.kind }));
      const changed = await page
        .evaluate(swapImages, { at: places, url: own.href, from: url })
        .catch(() => 0);
      // Added after the wait, not before it: images run side by side.
      r.images += changed;
      r.savedBytes += copy.saved ?? 0;
    };
    await Promise.all([...uses].map((u) => limit(() => shrink(u))));
  }
  r.ms = Date.now() - t0;
  return r;
}
