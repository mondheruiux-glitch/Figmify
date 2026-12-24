import type { Page } from 'playwright';
import picomatch from 'picomatch';

export interface AuthCheck {
  loginUrlPattern?: string;
  loggedOutSelector?: string;
}

export async function isLoggedOut(page: Page, finalUrl: string, auth: AuthCheck): Promise<boolean> {
  if (auth.loginUrlPattern && picomatch(auth.loginUrlPattern)(new URL(finalUrl).pathname)) return true;
  if (auth.loggedOutSelector) return (await page.locator(auth.loggedOutSelector).count()) > 0;
  return false;
}
