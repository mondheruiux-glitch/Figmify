import type { Page } from 'playwright';
import { log } from '../log.js';
import { sleep } from '../util.js';
import { imageDiff } from './page-lighten.js';
import {
  hidePicture,
  inkOf,
  isolateMedia,
  listMedia,
  packPicture,
  showPicture,
  type MediaItem,
} from './page-media.js';

const MAX_MEDIA = 20;
/** Share of the area that may look different with the picture in place. More: the element is put back. */
const MAX_DIFF = 0.03;
/** Pictures over this many characters are packed. */
const PACK_OVER = 400_000;
/** The longest part of a page that is looked at to call it blank. */
const MAX_LOOK_PX = 8000;
/** Fewer pixels than this are not a word, an icon or a line. */
const SPECKS = 30;

const dataUrl = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;

export interface MediaReport {
  /** Shown as a picture. */
  pictures: number;
  /** Videos and embedded pages that showed nothing to take a picture of. */
  empty: number;
}

async function picture(page: Page, m: MediaItem): Promise<'done' | 'empty' | 'kept'> {
  const shoot = (omitBackground = false) =>
    page.screenshot({
      clip: { x: m.x, y: m.y, width: m.width, height: m.height },
      fullPage: true,
      omitBackground,
      timeout: 10_000,
    });
  try {
    const before = await shoot();
    const again = await shoot(); // what moves by itself does not count as a difference
    await page.evaluate(isolateMedia, { i: m.i, on: true });
    let own: Buffer;
    try {
      own = await shoot(true);
    } finally {
      await page.evaluate(isolateMedia, { i: m.i, on: false });
    }
    const put = await page.evaluate(showPicture, { ...m, dataUrl: dataUrl(own) });
    if (put !== 'done') return put === 'empty' ? 'empty' : 'kept';
    const diff = await page.evaluate(imageDiff, {
      a: dataUrl(before),
      b: dataUrl(await shoot()),
      ref: dataUrl(again),
    });
    if (diff <= MAX_DIFF) {
      await page.evaluate(packPicture, { i: m.i, over: PACK_OVER });
      return 'done';
    }
    log('info', 'media.kept', { kind: m.kind, diff: Math.round(diff * 1000) / 1000 });
  } catch (e) {
    log('info', 'media.kept', { kind: m.kind, detail: String(e).slice(0, 80) });
  }
  await page.evaluate(hidePicture, { i: m.i }).catch(() => {});
  return 'kept';
}

/** Shows a picture in place of every video, canvas and embedded page, which would be empty boxes in Figma. */
export async function pictureMedia(page: Page): Promise<MediaReport> {
  const out: MediaReport = { pictures: 0, empty: 0 };
  const items = await page.evaluate(listMedia, MAX_MEDIA).catch(() => []);
  // One at a time: each hides the rest of the page for a moment.
  for (const m of items) {
    const r = await picture(page, m);
    if (r === 'done') out.pictures++;
    // An empty canvas is often only a drawing surface: nothing is missing.
    else if (r === 'empty' && m.kind !== 'canvas') out.empty++;
  }
  return out;
}

/** Nothing to see: one colour, but for a few specks or, without any words, half a percent. */
const nothing = (i: { off: number; all: number; words: boolean }) =>
  i.off < SPECKS || (!i.words && i.off / i.all < 0.005);

export async function isBlank(page: Page): Promise<boolean> {
  const top = await page.evaluate(inkOf, dataUrl(await page.screenshot({ timeout: 10_000 })));
  if (!nothing(top)) return false;
  // A tall empty first screen can have its content below.
  const { w, h, view } = await page.evaluate(() => ({
    w: document.documentElement.clientWidth,
    h: document.documentElement.scrollHeight,
    view: innerHeight,
  }));
  if (h <= view) return true;
  const clip = { x: 0, y: 0, width: w, height: Math.min(h, MAX_LOOK_PX) };
  const png = await page.screenshot({ clip, fullPage: true, scale: 'css', timeout: 15_000 });
  return nothing(await page.evaluate(inkOf, dataUrl(png)));
}

/** Waits for a blank page to show something. `true`: it is still blank. */
export async function staysBlank(page: Page, maxMs: number): Promise<{ blank: boolean; waited: boolean }> {
  const until = Date.now() + maxMs;
  let waited = false;
  try {
    while (await isBlank(page)) {
      if (Date.now() >= until) return { blank: true, waited };
      waited = true;
      await sleep(500);
    }
    return { blank: false, waited };
  } catch {
    // A page that cannot be looked at is not known to be blank.
    return { blank: false, waited };
  }
}
