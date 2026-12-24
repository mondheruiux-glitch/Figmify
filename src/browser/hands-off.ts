import type { Page, Request } from 'playwright';
import { changesSomething } from '../interactions/safety.js';

/** Pages lmcap is clicking on, with the addresses that were held back since they were armed. */
const armed = new WeakMap<Page, string[]>();

/** Call before clicking anything on a page: from now on nothing that looks like a change leaves it. */
export async function armPage(page: Page): Promise<void> {
  armed.set(page, []);
  for (const frame of page.frames())
    await frame
      .evaluate(() => {
        (window as unknown as { __lmcapHandsOff?: boolean }).__lmcapHandsOff = true;
      })
      .catch(() => undefined);
}

/** Before lmcap loads a page again itself: the new document starts as a plain visit. */
export function disarmPage(page: Page): void {
  armed.delete(page);
}

export const heldBack = (page: Page): string[] => armed.get(page) ?? [];

/** Files a page loads to draw itself are never held back, whatever their name says. */
const DRAWING = new Set(['script', 'stylesheet', 'font']);
const STATIC_FILE = /\.(css|js|mjs|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf)$/i;

/** True when the request must be aborted: its page is armed and its address says it changes something. */
export function holdBack(request: Request): boolean {
  let list: string[] | undefined;
  try {
    list = armed.get(request.frame().page());
  } catch {
    return false; // no frame: not from a page lmcap clicks on
  }
  if (!list || DRAWING.has(request.resourceType())) return false;
  const url = new URL(request.url());
  if (STATIC_FILE.test(url.pathname) || !changesSomething(url.pathname + url.search)) return false;
  list.push(request.url());
  return true;
}
