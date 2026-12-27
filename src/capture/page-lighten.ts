// Functions passed to page.evaluate. Each one is self-contained: no imports, no outer variables.
// They make a page lighter for Figma's capture script without changing how it looks:
// dense decorative blocks become one image, oversized images become smaller copies.

export interface DenseBlock {
  i: number;
  nodes: number;
  w: number;
  h: number;
}
export interface ImageCandidate {
  i: number;
  kind: 'img' | 'bg';
  url: string;
  w: number;
  h: number;
}

/**
 * Marks the outermost blocks with at least `minNodes` elements, at most `maxText` characters of text
 * and no controls (links, buttons, fields, media). Marked blocks get `data-lmcap-flatten="<i>"`.
 */
export function markDenseBlocks(o: { minNodes: number; maxText: number; maxBlocks: number }): DenseBlock[] {
  // A second round on the same page numbers its blocks afresh.
  for (const el of Array.from(document.querySelectorAll('[data-lmcap-flatten]')))
    el.removeAttribute('data-lmcap-flatten');
  const all = [document.body, ...Array.from(document.body.querySelectorAll('*'))];
  const count = new Map<Element, number>();
  for (let i = all.length - 1; i >= 0; i--) {
    const el = all[i]!;
    let c = 1;
    for (const k of Array.from(el.children)) c += count.get(k) ?? 1;
    count.set(el, c);
  }
  const CONTROLS =
    'a[href],button,input,select,textarea,[role="button"],[contenteditable="true"],video,iframe,canvas';
  const out: DenseBlock[] = [];
  const visit = (el: Element) => {
    if (out.length >= o.maxBlocks) return;
    const n = count.get(el) ?? 1;
    if (n < o.minNodes) return;
    const text = ((el as HTMLElement).innerText ?? '').trim().length;
    const r = el.getBoundingClientRect();
    if (
      el !== document.body &&
      text <= o.maxText &&
      !el.querySelector(CONTROLS) &&
      r.width >= 8 &&
      r.height >= 8
    ) {
      el.setAttribute('data-lmcap-flatten', String(out.length));
      out.push({ i: out.length, nodes: n, w: Math.round(r.width), h: Math.round(r.height) });
      return;
    }
    for (const k of Array.from(el.children)) visit(k);
  };
  visit(document.body);
  return out;
}

/**
 * Shows only the block (and its children) while it is screenshotted, so nothing that overlaps it is baked into
 * the image. Everything else keeps its layout but is invisible. `on: false` puts the page back.
 */
export function isolateBlock(o: { i: number; on: boolean }): boolean {
  const el = document.querySelector(`[data-lmcap-flatten="${o.i}"]`) as HTMLElement | null;
  if (!el) return false;
  const root = document.documentElement;
  const body = document.body;
  if (o.on) {
    // The page background must not end up inside the image: the section paints its own.
    root.setAttribute('data-lmcap-isolated', root.style.cssText);
    body.setAttribute('data-lmcap-isolated', body.style.cssText);
    root.style.setProperty('background', 'transparent', 'important');
    body.style.setProperty('background', 'transparent', 'important');
    root.style.setProperty('visibility', 'hidden', 'important');
    el.setAttribute('data-lmcap-vis', el.style.visibility);
    el.style.setProperty('visibility', 'visible', 'important');
  } else {
    root.style.cssText = root.getAttribute('data-lmcap-isolated') ?? '';
    root.removeAttribute('data-lmcap-isolated');
    body.style.cssText = body.getAttribute('data-lmcap-isolated') ?? '';
    body.removeAttribute('data-lmcap-isolated');
    el.style.visibility = el.getAttribute('data-lmcap-vis') ?? '';
    el.removeAttribute('data-lmcap-vis');
  }
  return true;
}

/** Page rectangle of a marked block, in document coordinates, limited to the page. */
export interface BlockRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export function blockRect(o: { i: number }): BlockRect | null {
  const el = document.querySelector(`[data-lmcap-flatten="${o.i}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  // Everything the block paints, not only its own box: children can sit outside it.
  let left = r.left;
  let top = r.top;
  let rightEdge = r.right;
  let bottomEdge = r.bottom;
  for (const k of Array.from(el.querySelectorAll('*'))) {
    const c = k.getBoundingClientRect();
    if (c.width === 0 && c.height === 0) continue;
    left = Math.min(left, c.left);
    top = Math.min(top, c.top);
    rightEdge = Math.max(rightEdge, c.right);
    bottomEdge = Math.max(bottomEdge, c.bottom);
  }
  // Whole pixels, so the image lands 1:1 on the page grid and is not resampled.
  const x = Math.max(0, Math.floor(left + scrollX));
  const y = Math.max(0, Math.floor(top + scrollY));
  const right = Math.min(document.documentElement.scrollWidth, Math.ceil(rightEdge + scrollX));
  const bottom = Math.min(document.documentElement.scrollHeight, Math.ceil(bottomEdge + scrollY));
  if (right - x < 4 || bottom - y < 4) return null;
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * Share of pixels (0 to 1) that differ between `a` and `b` by more than a few levels. When `ref` (a second shot of
 * the same state as `a`) is given, pixels that already differ between `a` and `ref` are live content (video,
 * animation, ticker) and are not counted.
 */
export async function imageDiff(o: { a: string; b: string; ref?: string }): Promise<number> {
  const load = async (u: string) => {
    const img = new Image();
    img.src = u;
    await img.decode();
    return img;
  };
  const [ia, ib, ir] = await Promise.all([load(o.a), load(o.b), o.ref ? load(o.ref) : Promise.resolve(null)]);
  const w = Math.min(ia.width, ib.width);
  const h = Math.min(ia.height, ib.height);
  const draw = (img: HTMLImageElement) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, w, h).data;
  };
  const da = draw(ia);
  const db = draw(ib);
  const dr = ir ? draw(ir) : null;
  const gap = (x: Uint8ClampedArray, y: Uint8ClampedArray, k: number) =>
    (Math.abs(x[k]! - y[k]!) + Math.abs(x[k + 1]! - y[k + 1]!) + Math.abs(x[k + 2]! - y[k + 2]!)) / 3;
  let different = 0;
  for (let k = 0; k < da.length; k += 4) {
    if (dr && gap(da, dr, k) > 6) continue;
    if (gap(da, db, k) > 6) different++;
  }
  return different / (w * h);
}

/** Puts a flattened block back as it was. */
export function restoreBlock(o: { i: number }): boolean {
  const el = document.querySelector(`[data-lmcap-flatten="${o.i}"]`) as HTMLElement | null;
  const saved = (
    window as unknown as { __lmcapFlat?: Record<number, { kids: Node[]; style: string | null }> }
  ).__lmcapFlat?.[o.i];
  if (!el || !saved) return false;
  el.replaceChildren(...saved.kids);
  if (saved.style === null) el.removeAttribute('style');
  else el.setAttribute('style', saved.style);
  return true;
}

/** Keeps the block itself (its box, background, position) and replaces its children with one image. */
export function replaceWithImage(o: {
  i: number;
  dataUrl: string;
  /** Where the image goes, in page coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
}): boolean {
  const el = document.querySelector(`[data-lmcap-flatten="${o.i}"]`) as HTMLElement | null;
  if (!el) return false;
  const w = window as unknown as { __lmcapFlat?: Record<number, { kids: Node[]; style: string | null }> };
  (w.__lmcapFlat ??= {})[o.i] = { kids: Array.from(el.childNodes), style: el.getAttribute('style') };
  const boxW = el.offsetWidth;
  const boxH = el.offsetHeight;
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.style.width = `${boxW}px`;
  el.style.height = `${boxH}px`;
  // The screenshot already shows the block as transformed, so the block must not transform it again.
  for (const p of ['transform', 'translate', 'rotate', 'scale']) el.style.setProperty(p, 'none', 'important');
  const img = document.createElement('img');
  img.alt = '';
  img.src = o.dataUrl;
  img.setAttribute('data-lmcap-flattened', '');
  el.replaceChildren(img);
  const box = el.getBoundingClientRect();
  img.style.cssText = `display:block;position:absolute;left:${o.x - (box.left + scrollX)}px;top:${o.y - (box.top + scrollY)}px;width:${o.width}px;height:${o.height}px;max-width:none;margin:0`;
  return true;
}

/**
 * Empties `<img>` elements that have no box at all (`display: none` on them or a parent). The capture sends their full
 * files with every screen otherwise: single-page apps keep every view in the page and hide it. An image with a box
 * (off screen, transparent, `visibility: hidden`, in a carousel) is left alone. Returns how many were emptied.
 */
export async function blankHiddenImages(): Promise<number> {
  const EMPTY = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  const emptied: HTMLImageElement[] = [];
  for (const img of Array.from(document.images)) {
    if (img.getClientRects().length > 0 || img.src === EMPTY) continue;
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img
      .closest('picture')
      ?.querySelectorAll('source')
      .forEach((s) => s.remove());
    img.src = EMPTY;
    emptied.push(img);
  }
  // The new source is taken up later: wait, so that the capture does not read the old one.
  await Promise.all(emptied.map((img) => img.decode().catch(() => {})));
  return emptied.length;
}

/**
 * Lists `<img>` elements whose file is clearly larger than `maxScale ×` their displayed size, and elements
 * with a single `url()` background. Marks them `data-lmcap-img="<i>"`. Skips data URLs, SVG and GIF.
 */
export function listImages(o: { maxScale: number }): ImageCandidate[] {
  const out: ImageCandidate[] = [];
  const skip = (u: string) =>
    !u || u.startsWith('data:') || u.startsWith('blob:') || /\.(svg|gif)(\?|#|$)/i.test(u);
  // A second round on the same page numbers its images afresh.
  for (const el of Array.from(document.querySelectorAll('[data-lmcap-img]')))
    el.removeAttribute('data-lmcap-img');
  // An element that already shows a smaller copy is listed with the file it came from, to shrink that again.
  const original = (el: Element, shown: string) =>
    shown.includes('lmcap-small=') ? el.getAttribute('data-lmcap-orig') : null;
  const add = (el: Element, kind: 'img' | 'bg', url: string, r: DOMRect) => {
    el.setAttribute('data-lmcap-img', String(out.length));
    out.push({ i: out.length, kind, url, w: r.width, h: r.height });
  };
  for (const img of Array.from(document.images)) {
    const r = img.getBoundingClientRect();
    const from = original(img, img.currentSrc);
    const url = from ?? img.currentSrc;
    if (r.width < 1 || r.height < 1 || !img.naturalWidth || skip(url)) continue;
    const fits =
      img.naturalWidth <= o.maxScale * r.width * 1.4 && img.naturalHeight <= o.maxScale * r.height * 1.4;
    if (fits && !from) continue;
    add(img, 'img', url, r);
  }
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    const m = /^url\("(.+?)"\)$/.exec(getComputedStyle(el).backgroundImage);
    if (!m) continue;
    const url = original(el, m[1]!) ?? m[1]!;
    if (skip(url)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    add(el, 'bg', new URL(url, location.href).href, r);
  }
  return out;
}

/**
 * Decodes the image bytes (a same-origin blob, so images from other sites work too), draws them at most
 * `maxScale ×` the displayed size and `maxSide` px, encodes JPEG when no pixel is transparent and PNG
 * otherwise. Returns the new data URL, or null when it is not at least 30% smaller than the original.
 */
export async function resizeImage(o: {
  b64: string;
  type: string;
  w: number;
  h: number;
  maxScale: number;
  quality: number;
  maxSide: number;
}): Promise<string | null> {
  const bin = atob(o.b64);
  const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  const bmp = await createImageBitmap(new Blob([bytes], { type: o.type }));
  const k = Math.min(
    1,
    (o.maxScale * o.w) / bmp.width,
    (o.maxScale * o.h) / bmp.height,
    o.maxSide / Math.max(bmp.width, bmp.height),
  );
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(bmp.width * k));
  cv.height = Math.max(1, Math.round(bmp.height * k));
  const g = cv.getContext('2d');
  if (!g) return null;
  g.drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close();
  const px = g.getImageData(0, 0, cv.width, cv.height).data;
  let alpha = false;
  for (let p = 3; p < px.length; p += 16) {
    if (px[p]! < 250) {
      alpha = true;
      break;
    }
  }
  const url = cv.toDataURL(alpha ? 'image/png' : 'image/jpeg', o.quality);
  // Compare like with like: the capture script would send the original as base64.
  if (url.length > o.b64.length * 0.7) return null;
  return url;
}

/** Shows the file at `url` in every listed element. Returns how many were changed. */
export async function swapImages(o: {
  at: { i: number; kind: 'img' | 'bg' }[];
  url: string;
  /** The file the smaller copy was made of, kept on the element. */
  from?: string;
}): Promise<number> {
  let done = 0;
  for (const { i, kind } of o.at) {
    const el = document.querySelector(`[data-lmcap-img="${i}"]`) as HTMLElement | null;
    if (!el) continue;
    done++;
    if (o.from) el.setAttribute('data-lmcap-orig', o.from);
    if (kind === 'img') {
      const img = el as HTMLImageElement;
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      img
        .closest('picture')
        ?.querySelectorAll('source')
        .forEach((s) => s.remove());
      img.src = o.url;
      await img.decode().catch(() => {});
    } else el.style.setProperty('background-image', `url("${o.url}")`, 'important');
  }
  return done;
}
