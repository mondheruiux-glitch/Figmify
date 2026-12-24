/**
 * Page scripts for the click probe. Each function runs inside the page through `page.evaluate`,
 * so it is self-contained: no imports, no outer variables.
 */

export interface Clickable {
  /** Stable CSS path of the element. */
  key: string;
  label: string;
  role: string | null;
  tag: string;
  type: string | null;
  href: string | null;
  inForm: boolean;
  testId: string | null;
  /** The document's `lang` attribute. */
  lang?: string | null;
  region: 'header' | 'nav' | 'main' | 'footer' | 'aside' | 'dialog';
  /** The existing state explorer handles it already (tabs with ARIA, disclosures, menus, dialogs, details). */
  explorer: boolean;
}

/** Visible elements that are not plain links or form fields but do something when clicked. */
export function collectClickables(max: number): Clickable[] {
  const cssPath = (el: Element): string => {
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return `#${el.id}`;
    const parts: string[] = [];
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
      const parent = e.parentElement;
      const same = parent ? Array.from(parent.children).filter((c) => c.tagName === e!.tagName) : [];
      parts.unshift(
        same.length > 1
          ? `${e.tagName.toLowerCase()}:nth-of-type(${same.indexOf(e) + 1})`
          : e.tagName.toLowerCase(),
      );
    }
    return `body > ${parts.join(' > ')}`;
  };
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const nameOf = (el: Element) =>
    (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? el.getAttribute('title') ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  const regionOf = (el: Element): Clickable['region'] => {
    if (el.closest('dialog, [role="dialog"], [aria-modal="true"]')) return 'dialog';
    if (el.closest('header, [role="banner"]')) return 'header';
    if (el.closest('nav, [role="navigation"]')) return 'nav';
    if (el.closest('footer, [role="contentinfo"]')) return 'footer';
    if (el.closest('aside, [role="complementary"]')) return 'aside';
    return 'main';
  };
  const SELECTOR = [
    'button',
    '[role="button"]',
    '[role="link"]',
    '[role="menuitem"]',
    '[role="tab"]',
    '[role="option"]',
    '[onclick]',
    '[data-href]',
    '[data-route]',
    '[data-to]',
    '[routerlink]',
    '[ng-reflect-router-link]',
  ].join(',');
  const EXPLORER = [
    '[aria-expanded]',
    '[aria-haspopup]',
    '[aria-controls]',
    '[role="tab"]',
    '[data-bs-toggle]',
    '[data-toggle]',
    'summary',
  ].join(',');
  const picked: Element[] = [];
  const seen = new Set<Element>();
  const consider = (el: Element) => {
    if (seen.has(el) || picked.length >= max) return;
    seen.add(el);
    const tag = el.tagName.toLowerCase();
    if (tag === 'a' && el.hasAttribute('href')) return;
    if (['input', 'select', 'textarea', 'option', 'html', 'body'].includes(tag)) return;
    if (!visible(el)) return;
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return;
    picked.push(el);
  };
  for (const el of Array.from(document.querySelectorAll(SELECTOR))) consider(el);
  // `cursor: pointer` with no clickable ancestor: the topmost element that shows a hand.
  if (picked.length < max) {
    const all = Array.from(document.body.querySelectorAll('*')).slice(0, 3000);
    for (const el of all) {
      if (seen.has(el) || getComputedStyle(el).cursor !== 'pointer') continue;
      const parent = el.parentElement;
      if (parent && getComputedStyle(parent).cursor === 'pointer') continue;
      if (el.closest(SELECTOR) && el.closest(SELECTOR) !== el) continue;
      consider(el);
    }
  }
  // An element inside another picked element is the same click target.
  const out: Clickable[] = [];
  for (const el of picked) {
    if (picked.some((o) => o !== el && o.contains(el))) continue;
    const form = el.closest('form');
    out.push({
      key: cssPath(el),
      label: nameOf(el),
      role: el.getAttribute('role') ?? (el.tagName === 'BUTTON' ? 'button' : null),
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute('type'),
      href: el.getAttribute('href') ?? el.getAttribute('data-href'),
      inForm: Boolean(form),
      testId: el.getAttribute('data-testid'),
      lang: document.documentElement.getAttribute('lang'),
      region: regionOf(el),
      explorer: el.matches(EXPLORER),
    });
  }
  return out;
}

/** The visible words of the page's main area (or the body), lowercased, in order. At most 1500 words. */
export function readMainWords(): string[] {
  const root = document.querySelector('main, [role="main"]') ?? document.body;
  const text = ((root as HTMLElement).innerText ?? '').toLowerCase();
  return text
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 1500);
}

/** True when a dialog, modal or popover is open and visible. */
export function overlayOpen(): boolean {
  const els = document.querySelectorAll(
    'dialog[open], [role="dialog"], [aria-modal="true"], [popover]:popover-open',
  );
  return Array.from(els).some((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  });
}
