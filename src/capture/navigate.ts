import type { Page } from 'playwright';
import { AppError } from '../errors.js';
import { inScope, type Scope } from '../url/scope.js';
import { isLoggedOut, type AuthCheck } from './auth.js';

export async function navigate(
  page: Page,
  url: string,
  scope: Scope,
  o: { timeoutMs: number; auth?: AuthCheck },
): Promise<{ status: number; finalUrl: string; ms: number }> {
  const t0 = Date.now();
  let status = 0;
  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: o.timeoutMs });
    status = resp?.status() ?? 0;
  } catch (e) {
    const msg = String(e);
    if (/ERR_BLOCKED_BY_CLIENT/.test(msg))
      throw new AppError('LMC-NAV-003', 'navigation was blocked as off scope');
    throw new AppError('LMC-NAV-001', msg.slice(0, 200), true);
  }
  const finalUrl = page.url();
  // Redirects are not seen by the route guard, so check where we actually ended up.
  if (!inScope(finalUrl, scope)) throw new AppError('LMC-NAV-003', new URL(finalUrl).origin);
  if (status === 401 || status === 403) throw new AppError('LMC-AUTH-001', `HTTP ${status}`);
  if (status >= 400) throw new AppError('LMC-NAV-002', `HTTP ${status}`, status >= 500);
  if (o.auth && (await isLoggedOut(page, finalUrl, o.auth)))
    throw new AppError('LMC-AUTH-001', 'landed on the login page');
  return { status, finalUrl, ms: Date.now() - t0 };
}
