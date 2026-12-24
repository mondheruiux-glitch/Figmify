import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import picomatch from 'picomatch';
import type { Paths } from '../paths.js';

export const authFileFor = (p: Paths, origin: string) =>
  join(p.auth, `${new URL(origin).host.replace(/[^a-z0-9.-]/gi, '_')}.json`);

export async function saveSession(
  ctx: BrowserContext,
  file: string,
): Promise<{ cookies: number; origins: number }> {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const state = await ctx.storageState({ path: file, indexedDB: true });
  chmodSync(file, 0o600);
  return { cookies: state.cookies.length, origins: state.origins.length };
}

/** Opens a dedicated profile; the person logs in by hand (MFA included); lmcap only saves the resulting session. */
export async function runLogin(o: {
  url: string;
  profileDir: string;
  outFile: string;
  successUrl?: string;
  waitForUser: (page: Page) => Promise<void>;
  headless?: boolean;
}): Promise<{ cookies: number; origins: number }> {
  mkdirSync(o.profileDir, { recursive: true, mode: 0o700 });
  const ctx = await chromium.launchPersistentContext(o.profileDir, {
    headless: o.headless ?? false,
    viewport: null,
  });
  try {
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto(o.url, { waitUntil: 'domcontentloaded' });
    const waits = [o.waitForUser(page)];
    if (o.successUrl) {
      const match = picomatch(o.successUrl);
      waits.push(page.waitForURL((u) => match(u.pathname), { timeout: 15 * 60_000 }).then(() => undefined));
    }
    await Promise.race(waits);
    return await saveSession(ctx, o.outFile);
  } finally {
    await ctx.close();
  }
}
