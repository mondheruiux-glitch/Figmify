import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lighten } from '../../src/capture/lighten.js';
import {
  blockRect,
  imageDiff,
  listImages,
  markDenseBlocks,
  replaceWithImage,
  resizeImage,
  swapImages,
} from '../../src/capture/page-lighten.js';
import { startFixtureServer, type Fixture } from '../fixtures/server.js';

let fx: Fixture;
let browser: Browser;
let bigPng: Buffer;

/** A 3000×2000 opaque PNG with noise, so it does not compress to nothing. */
export async function makeBigPng(b: Browser): Promise<Buffer> {
  const p = await b.newPage();
  const url = await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 3000;
    c.height = 2000;
    const g = c.getContext('2d')!;
    const img = g.createImageData(3000, 2000);
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = (i * 7) % 255;
      img.data[i + 1] = Math.random() * 255;
      img.data[i + 2] = 120;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  });
  await p.close();
  return Buffer.from(url.split(',')[1]!, 'base64');
}

beforeAll(async () => {
  fx = await startFixtureServer();
  browser = await chromium.launch();
  bigPng = await makeBigPng(browser);
});
afterAll(async () => {
  await browser.close();
  await fx.close();
});

describe('page-lighten', () => {
  it('flattens the dense grid and shrinks oversized images', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route('**/big.png', (r) => r.fulfill({ body: bigPng, contentType: 'image/png' }));
    await page.goto(`${fx.base}/heavy`);
    await page.waitForFunction(() => (document.getElementById('photo') as HTMLImageElement).complete);

    const blocks = await page.evaluate(markDenseBlocks, { minNodes: 300, maxText: 0, maxBlocks: 10 });
    expect(blocks).toEqual([{ i: 0, nodes: 2441, w: 1440, h: 600 }]); // the grid, not its section (it has a heading)
    const rect = (await page.evaluate(blockRect, { i: 0 }))!;
    const shot = await page.locator('[data-lmcap-flatten="0"]').screenshot();
    const dataUrl = `data:image/png;base64,${shot.toString('base64')}`;
    expect(await page.evaluate(replaceWithImage, { i: 0, dataUrl, ...rect })).toBe(true);
    expect(await page.locator('#grid > *').count()).toBe(1);
    expect(await page.locator('#grid').boundingBox()).toMatchObject({ width: 1440, height: 600 });

    const imgs = await page.evaluate(listImages, { maxScale: 2 });
    expect(imgs.map((x) => x.kind).sort()).toEqual(['bg', 'img']);
    for (const x of imgs) {
      const url = await page.evaluate(resizeImage, {
        w: x.w,
        h: x.h,
        b64: bigPng.toString('base64'),
        type: 'image/png',
        maxScale: 2,
        quality: 0.85,
        maxSide: 4096,
      });
      expect(url).not.toBeNull();
      expect(await page.evaluate(swapImages, { at: [x], url: url! })).toBe(1);
    }
    const photo = await page
      .locator('#photo')
      .evaluate((i: HTMLImageElement) => [i.naturalWidth, i.currentSrc.slice(0, 15)]);
    expect(photo).toEqual([600, 'data:image/jpeg']);
    expect(await page.locator('a[href="/"]').count()).toBe(1);
    await page.close();
  });

  it('leaves pages without heavy content alone', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${fx.base}/about`);
    expect(await page.evaluate(markDenseBlocks, { minNodes: 300, maxText: 0, maxBlocks: 10 })).toEqual([]);
    expect(await page.evaluate(listImages, { maxScale: 2 })).toEqual([]);
    await page.close();
  });

  it('gives every use of a file the same smaller copy, so it is still sent once', async () => {
    const run = async (uses: number) => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.context().route('**/big.png', (r) => r.fulfill({ body: bigPng, contentType: 'image/png' }));
      await page.goto(`${fx.base}/`);
      await page.evaluate(async (n) => {
        document.body.innerHTML = '<img src="/big.png" width="600" height="400">'.repeat(n);
        await Promise.all(Array.from(document.images, (i) => i.decode()));
      }, uses);
      const get = async () => ({
        ok: () => true,
        body: async () => bigPng,
        headers: () => ({ 'content-type': 'image/png' }),
      });
      const ctx = { request: { get } } as unknown as BrowserContext;
      const rep = await lighten(page, ctx, { flatten: false, images: true, dpr: 1 }, 0);
      const srcs = await page.evaluate(() =>
        Array.from(document.images, (i) => `${i.naturalWidth} ${i.src}`),
      );
      await page.close();
      return [rep.images, new Set(srcs).size, srcs.every((s) => /^1200 .*lmcap-small/.test(s))];
    };
    expect(await run(2)).toEqual([2, 1, true]);
    expect(await run(60)).toEqual([60, 1, true]);
  });

  it('keeps a flattened block when the page looks the same without its layers', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${fx.base}/heavy`);
    const rep = await lighten(page, page.context(), { flatten: true, images: false, dpr: 1 }, 0);
    expect(rep).toMatchObject({ flattened: 1, reverted: 0 });
    expect(await page.locator('#grid > *').count()).toBe(1);
    await page.close();
  });

  it('includes parts painted outside the block box in the image', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${fx.base}/spill`);
    const rep = await lighten(page, page.context(), { flatten: true, images: false, dpr: 1 }, 0);
    expect(rep).toMatchObject({ flattened: 1, reverted: 0 });
    expect(await page.locator('#box > *').count()).toBe(1);
    expect(await page.locator('.spill').count()).toBe(0);
    // The pink square is still painted where it was.
    const px = await page.screenshot({ clip: { x: 40 + 560, y: 40 + 60 + 80, width: 4, height: 4 } });
    expect(px.length).toBeGreaterThan(0);
    await page.close();
  });

  it('puts a block back when it looks different once its layers are gone', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${fx.base}/blend`);
    const before = await page.locator('#box > *').count();
    const rep = await lighten(page, page.context(), { flatten: true, images: false, dpr: 1 }, 0);
    expect(rep).toMatchObject({ flattened: 0, reverted: 1 });
    expect(await page.locator('#box > *').count()).toBe(before);
    await page.close();
  });

  it('keeps a rotated, skewed pattern looking the same', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${fx.base}/skew`);
    const clip = { x: 0, y: 70, width: 1440, height: 400 };
    const before = await page.screenshot({ clip, fullPage: true });
    const rep = await lighten(page, page.context(), { flatten: true, images: false, dpr: 1 }, 0);
    expect(rep).toMatchObject({ flattened: 1, reverted: 0 });
    expect(await page.locator('.section > img[data-lmcap-flattened]').count()).toBe(1);
    const after = await page.screenshot({ clip, fullPage: true });
    const diff = await page.evaluate(imageDiff, {
      a: `data:image/png;base64,${before.toString('base64')}`,
      b: `data:image/png;base64,${after.toString('base64')}`,
    });
    expect(diff).toBeLessThan(0.002);
    await page.close();
  });
});
