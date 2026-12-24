import type { Page, Locator as PwLocator } from 'playwright';
import picomatch from 'picomatch';
import { AppError } from '../errors.js';
import { armPage } from '../browser/hands-off.js';
import { inScope, type Scope } from '../url/scope.js';
import { demoPng } from './demo-image.js';
import { canAdvance, classifyControl, SENSITIVE_FIELD } from './safety.js';
import type { Locator, Mock, Step } from './manifest.js';
import { waitDomSettled } from './page-settle.js';

/** Mocks answer GET requests only; everything else still goes through the guards. */
export async function installMocks(page: Page, mocks: Mock[]): Promise<void> {
  for (const m of mocks) {
    const match = picomatch(m.url);
    await page.route(
      (u) => match(u.pathname + u.search) || match(u.href),
      async (route, req) => {
        if (req.method() !== 'GET') return route.fallback();
        if (m.delayMs) await new Promise((r) => setTimeout(r, m.delayMs));
        if (m.json === undefined && m.delayMs) return route.fallback();
        return route.fulfill({
          status: m.status,
          contentType: 'application/json',
          body: JSON.stringify(m.json ?? null),
        });
      },
    );
  }
}

export function resolveLocator(page: Page, l: Locator): PwLocator {
  if ('role' in l)
    return page
      .getByRole(l.role as Parameters<Page['getByRole']>[0], { name: l.name, exact: l.exact })
      .first();
  if ('label' in l) return page.getByLabel(l.label).first();
  if ('text' in l) return page.getByText(l.text).first();
  if ('testId' in l) return page.getByTestId(l.testId).first();
  return page.locator(l.css).first();
}

async function guardClick(target: PwLocator, trusted: boolean) {
  if (trusted) return;
  const info = await target.evaluate((el) => ({
    tag: el.tagName.toLowerCase(),
    role: el.getAttribute('role'),
    name: (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').trim().slice(0, 80),
    type: el.getAttribute('type'),
    href: el.getAttribute('href'),
    inForm: Boolean(el.closest('form')),
    testId: el.getAttribute('data-testid'),
    lang: document.documentElement.getAttribute('lang'),
  }));
  const verdict = classifyControl({ kind: 'disclosure', ...info });
  if (!verdict.safe) throw new AppError('LMC-INT-002', `${verdict.reason}: "${info.name}"`);
}

export async function replaySteps(
  page: Page,
  steps: Step[],
  o: { scope: Scope; trusted: boolean },
): Promise<{ urlChanged: boolean }> {
  const startUrl = page.url();
  // Steps the user wrote in a manifest are their own; steps lmcap found must change nothing.
  if (!o.trusted) await armPage(page);
  for (const step of steps) {
    try {
      if ('click' in step) {
        const t = resolveLocator(page, step.click);
        await guardClick(t, o.trusted);
        await t.click({ timeout: 5000 });
      } else if ('advance' in step) {
        const t = resolveLocator(page, step.advance);
        const name = await t.evaluate((el) =>
          (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim(),
        );
        if (!o.trusted && !canAdvance(name))
          throw new AppError('LMC-INT-002', `not an advance button: "${name}"`);
        await t.click({ timeout: 5000 });
      } else if ('choose' in step) {
        const t = resolveLocator(page, step.choose);
        const ok = await t.evaluate((el) =>
          el.matches(
            'input[type=radio], input[type=checkbox], [role=radio], [role=checkbox], [aria-pressed]',
          ),
        );
        if (!ok) throw new AppError('LMC-INT-002', 'choose only toggles radios and checkboxes');
        // Styled controls often hide the input under its label: the DOM click works for both.
        await t.evaluate((el) => (el as HTMLElement).click());
      } else if ('upload' in step)
        await resolveLocator(page, step.upload).setInputFiles(
          { name: 'demo.png', mimeType: 'image/png', buffer: demoPng() },
          { timeout: 5000 },
        );
      else if ('hover' in step) await resolveLocator(page, step.hover).hover({ timeout: 5000 });
      else if ('fill' in step) {
        const t = resolveLocator(page, step.fill.target);
        const about = await t.evaluate((el) =>
          ['type', 'name', 'id', 'autocomplete', 'placeholder', 'aria-label']
            .map((a) => el.getAttribute(a) ?? '')
            .join(' '),
        );
        if (/password/i.test(about) || (!o.trusted && SENSITIVE_FIELD.test(about)))
          throw new AppError('LMC-INT-002', 'password, card and bank fields are never filled');
        await t.fill(step.fill.value, { timeout: 5000 });
      } else if ('press' in step) await page.keyboard.press(step.press);
      else if ('select' in step)
        await resolveLocator(page, step.select.target).selectOption(step.select.value, { timeout: 5000 });
      else if ('check' in step) await resolveLocator(page, step.check).check({ timeout: 5000 });
      else if ('waitFor' in step)
        await page.waitForSelector(step.waitFor, { state: 'visible', timeout: 10_000 });
      else if ('wait' in step) await page.waitForTimeout(step.wait);
      else if ('scrollTo' in step)
        await resolveLocator(page, step.scrollTo).scrollIntoViewIfNeeded({ timeout: 5000 });
      else if ('validate' in step) {
        const form = step.validate.form
          ? resolveLocator(page, step.validate.form)
          : page.locator('form').first();
        // requestSubmit runs constraint validation first; an invalid empty form never submits.
        // If it is valid or `novalidate`, any POST it makes is aborted by the mutation guard.
        await form.evaluate((f) => (f as HTMLFormElement).requestSubmit());
      }
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError('LMC-INT-001', `${Object.keys(step)[0]}: ${String(e).slice(0, 160)}`, true);
    }
    await page.evaluate(waitDomSettled, { quietMs: 250, maxMs: 2000 }).catch(() => undefined);
    if (!inScope(page.url(), o.scope)) throw new AppError('LMC-NAV-003', 'an interaction left the site');
  }
  return { urlChanged: page.url() !== startUrl };
}
