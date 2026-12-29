// Functions passed to page.evaluate. Each one is self-contained: no imports, no outer variables.
// Figma's capture script reads the page's elements, and a video, a canvas or an embedded page has none to read. These
// find them and show a picture of what each one displays in its place.

export type MediaKind = 'video' | 'canvas' | 'embed';
export interface MediaItem {
  i: number;
  kind: MediaKind;
  /** The part of it that is on the page, in page coordinates and whole pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Waits until every visible video has a frame to show, and one that plays by itself is past its fade-in. */
export async function videosReady(maxMs: number): Promise<number> {
  const videos: HTMLVideoElement[] = [];
  const walk = (root: Document | ShadowRoot) => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el instanceof HTMLVideoElement && el.getBoundingClientRect().width >= 16) videos.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  for (const v of videos) {
    if (v.readyState < 2 && !v.poster && v.preload === 'none') {
      v.preload = 'auto';
      v.load();
    }
    if (v.autoplay && v.paused) {
      v.muted = true;
      v.play().catch(() => {});
    }
  }
  const NO_SOURCE = 3;
  const settled = (v: HTMLVideoElement) => {
    if (v.error || v.networkState === NO_SOURCE) return true;
    if (v.readyState < 2) return !!v.poster && !v.autoplay;
    return !v.autoplay || v.paused || v.currentTime >= Math.min(1, (v.duration || 2) / 2);
  };
  const end = performance.now() + maxMs;
  while (performance.now() < end && !videos.every(settled)) await new Promise((r) => setTimeout(r, 100));
  return videos.length;
}

/** Lists the visible videos, canvases and embedded pages, also inside open shadow roots. */
export function listMedia(max: number): MediaItem[] {
  const w = window as unknown as { __lmcapMedia?: HTMLElement[] };
  const els: HTMLElement[] = (w.__lmcapMedia = []);
  const out: MediaItem[] = [];
  const walk = (root: Document | ShadowRoot) => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el.shadowRoot) walk(el.shadowRoot);
      if (out.length >= max || !/^(video|canvas|iframe|embed|object)$/i.test(el.tagName)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 16 || r.height < 16 || getComputedStyle(el).visibility !== 'visible') continue;
      const x = Math.max(0, Math.floor(r.left + scrollX));
      const y = Math.max(0, Math.floor(r.top + scrollY));
      const right = Math.min(document.documentElement.scrollWidth, Math.ceil(r.right + scrollX));
      const bottom = Math.min(document.documentElement.scrollHeight, Math.ceil(r.bottom + scrollY));
      if (right - x < 16 || bottom - y < 16) continue;
      const tag = el.tagName.toLowerCase();
      out.push({
        i: els.length,
        kind: tag === 'video' || tag === 'canvas' ? tag : 'embed',
        x,
        y,
        width: right - x,
        height: bottom - y,
      });
      els.push(el as HTMLElement);
    }
  };
  walk(document);
  return out;
}

/**
 * Shows only this element while its picture is taken, so that a title or a button over it stays a layer of its own.
 * Everything else keeps its place. `on: false` puts the page back.
 */
export function isolateMedia(o: { i: number; on: boolean }): boolean {
  const el = (window as unknown as { __lmcapMedia?: HTMLElement[] }).__lmcapMedia?.[o.i];
  if (!el) return false;
  const old = document.getElementById('lmcap-isolate');
  if (o.on) {
    const css = document.createElement('style');
    css.id = 'lmcap-isolate';
    css.textContent =
      '*,*::before,*::after{visibility:hidden!important;opacity:1!important;transition:none!important}' +
      'html,body{background:transparent!important}';
    document.documentElement.append(css);
    el.setAttribute('data-lmcap-style', el.getAttribute('style') ?? '');
    el.style.setProperty('visibility', 'visible', 'important');
    el.style.setProperty('opacity', '1', 'important');
  } else {
    old?.remove();
    const style = el.getAttribute('data-lmcap-style');
    if (style) el.setAttribute('style', style);
    else el.removeAttribute('style');
    el.removeAttribute('data-lmcap-style');
  }
  return true;
}

/**
 * Hides the element and puts its picture in the same place with the same size. `empty`: the picture shows nothing (a
 * video that did not load, a player that was blocked), so nothing is changed.
 */
export async function showPicture(o: MediaItem & { dataUrl: string }): Promise<'done' | 'empty' | 'gone'> {
  const el = (window as unknown as { __lmcapMedia?: HTMLElement[] }).__lmcapMedia?.[o.i];
  if (!el) return 'gone';
  const shot = new Image();
  shot.src = o.dataUrl;
  await shot.decode();
  const box = el.getBoundingClientRect();
  const scale = shot.width / o.width;
  // The whole element, also the part that is outside the page or cut off by a parent. The browser paints a box that
  // starts between two pixels from the nearest one, so the picture is laid out on the same grid.
  const snap = (v: number) => Math.round(v * scale);
  const [left, top] = [snap(box.left + scrollX), snap(box.top + scrollY)];
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, snap(box.right + scrollX) - left);
  cv.height = Math.max(1, snap(box.bottom + scrollY) - top);
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(shot, snap(o.x) - left, snap(o.y) - top);
  const px = g.getImageData(0, 0, cv.width, cv.height).data;
  let first = -1;
  let clear = false;
  let mixed = false;
  for (let k = 0; k < px.length; k += 4) {
    if (px[k + 3]! < 250) clear = true;
    if (px[k + 3]! < 8) continue;
    if (first < 0) first = k;
    else if (
      Math.abs(px[k]! - px[first]!) +
        Math.abs(px[k + 1]! - px[first + 1]!) +
        Math.abs(px[k + 2]! - px[first + 2]!) >
      24
    )
      mixed = true;
    if (mixed && clear) break;
  }
  if (!mixed) return 'empty';
  const cs = getComputedStyle(el);
  const img = document.createElement('img');
  img.alt = el.getAttribute('title') ?? el.getAttribute('aria-label') ?? '';
  img.setAttribute('data-lmcap-media', String(o.i));
  img.src = cv.toDataURL('image/png');
  if (!clear) img.setAttribute('data-lmcap-opaque', '');
  const same = [
    'position,top,left,z-index,float,margin-top,margin-right,margin-bottom,margin-left,vertical-align',
    'align-self,justify-self,order,grid-row-start,grid-row-end,grid-column-start,grid-column-end,opacity',
  ];
  for (const p of same.join(',').split(',')) img.style.setProperty(p, cs.getPropertyValue(p), 'important');
  const set = (p: string, v: string) => img.style.setProperty(p, v, 'important');
  set('display', cs.display);
  set('flex', '0 0 auto');
  for (const p of ['padding', 'border', 'min-width', 'min-height']) set(p, '0');
  for (const p of ['max-width', 'max-height', 'transform', 'filter', 'animation', 'transition'])
    set(p, 'none');
  set('object-fit', 'fill');
  set('box-sizing', 'border-box');
  set('width', `${box.width}px`);
  set('height', `${box.height}px`);
  el.setAttribute('data-lmcap-style', el.getAttribute('style') ?? '');
  el.after(img);
  el.style.setProperty('display', 'none', 'important');
  await img.decode().catch(() => {});
  // The picture already shows the element moved by its own transform.
  const now = img.getBoundingClientRect();
  const [dx, dy] = [box.left - now.left, box.top - now.top];
  if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) set('translate', `${dx}px ${dy}px`);
  return 'done';
}

/** Sends a large picture without see-through parts (a frame of a film, a map) as JPEG: a tenth of the size. */
export async function packPicture(o: { i: number; over: number }): Promise<boolean> {
  const el = (window as unknown as { __lmcapMedia?: HTMLElement[] }).__lmcapMedia?.[o.i];
  const img = el?.nextElementSibling;
  if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-lmcap-opaque')) return false;
  if (img.src.length < o.over) return false;
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth;
  cv.height = img.naturalHeight;
  cv.getContext('2d')!.drawImage(img, 0, 0);
  img.src = cv.toDataURL('image/jpeg', 0.88);
  await img.decode().catch(() => {});
  return true;
}

/** Takes the picture away again and shows the element itself. */
export function hidePicture(o: { i: number }): boolean {
  const el = (window as unknown as { __lmcapMedia?: HTMLElement[] }).__lmcapMedia?.[o.i];
  if (!el?.hasAttribute('data-lmcap-style')) return false;
  const next = el.nextElementSibling;
  if (next?.getAttribute('data-lmcap-media') === String(o.i)) next.remove();
  const style = el.getAttribute('data-lmcap-style');
  if (style) el.setAttribute('style', style);
  else el.removeAttribute('style');
  el.removeAttribute('data-lmcap-style');
  return true;
}

/** How many pixels of a screenshot differ from its most used colour, and whether the page has words to read. */
export async function inkOf(dataUrl: string): Promise<{ off: number; all: number; words: boolean }> {
  const shot = new Image();
  shot.src = dataUrl;
  await shot.decode();
  const cv = document.createElement('canvas');
  cv.width = shot.width;
  cv.height = shot.height;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(shot, 0, 0);
  const px = new Uint32Array(g.getImageData(0, 0, cv.width, cv.height).data.buffer);
  // The most used colour, from every 101st pixel; then only the pixels that differ from it are counted.
  const n = new Map<number, number>();
  let most = px[0]!;
  for (let k = 0; k < px.length; k += 101) {
    const c = (n.get(px[k]!) ?? 0) + 1;
    n.set(px[k]!, c);
    if (c > (n.get(most) ?? 0)) most = px[k]!;
  }
  let off = 0;
  for (const p of px) if (p !== most) off++;
  return { off, all: px.length, words: document.body.innerText.trim().length > 2 };
}
