import type { ControlInfo } from './safety.js';
import type { Locator } from './manifest.js';

export type RawControl = ControlInfo & { css: string; roleForLocator: string | null };

export function collectControls(max: number): RawControl[] {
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
  const nameOf = (el: Element) =>
    (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? el.getAttribute('title') ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const implicitRole = (el: Element) =>
    el.getAttribute('role') ??
    ({ BUTTON: 'button', A: 'link', SUMMARY: null, FORM: 'form' } as Record<string, string | null>)[
      el.tagName
    ] ??
    null;
  const kindOf = (el: Element): RawControl['kind'] | null => {
    if (el.tagName === 'SUMMARY') return 'details';
    if (el.getAttribute('role') === 'tab') return el.getAttribute('aria-selected') === 'true' ? null : 'tab';
    const popup = el.getAttribute('aria-haspopup');
    if (popup && popup !== 'false' && popup !== 'dialog') return 'menu';
    const controls = el.getAttribute('aria-controls');
    const target = controls ? document.getElementById(controls) : null;
    if (
      popup === 'dialog' ||
      target?.tagName === 'DIALOG' ||
      target?.getAttribute('role') === 'dialog' ||
      /modal/.test(el.getAttribute('data-bs-toggle') ?? el.getAttribute('data-toggle') ?? '')
    )
      return 'dialog';
    if (el.getAttribute('aria-expanded') === 'false') return 'disclosure';
    return null;
  };
  const selector = [
    '[aria-expanded="false"]',
    '[role="tab"]',
    'details:not([open]) > summary',
    '[aria-haspopup]',
    '[aria-controls]',
    '[data-bs-toggle]',
    '[data-toggle]',
  ].join(',');
  const seen = new Set<Element>();
  const out: RawControl[] = [];
  for (const el of Array.from(document.querySelectorAll(selector))) {
    if (out.length >= max || seen.has(el) || !visible(el)) continue;
    seen.add(el);
    const kind = kindOf(el);
    if (!kind) continue;
    const form = el.closest('form');
    out.push({
      kind,
      tag: el.tagName.toLowerCase(),
      role: implicitRole(el),
      roleForLocator: el.getAttribute('role') ?? (el.tagName === 'BUTTON' ? 'button' : null),
      name: nameOf(el),
      type: el.getAttribute('type'),
      href: el.getAttribute('href'),
      inForm: Boolean(form),
      testId: el.getAttribute('data-testid'),
      lang: document.documentElement.getAttribute('lang'),
      css: cssPath(el),
    });
  }
  for (const form of Array.from(document.querySelectorAll('form'))) {
    if (
      out.length >= max ||
      !visible(form) ||
      !form.querySelector('[required], [aria-required="true"], [pattern], [type="email"]')
    )
      continue;
    const name = (
      form.getAttribute('aria-label') ??
      form.querySelector('h1,h2,h3,legend')?.textContent ??
      form.getAttribute('name') ??
      'Form'
    )
      .trim()
      .slice(0, 80);
    out.push({
      kind: 'validation',
      tag: 'form',
      role: 'form',
      roleForLocator: null,
      name,
      type: null,
      href: null,
      inForm: true,
      testId: form.getAttribute('data-testid'),
      lang: document.documentElement.getAttribute('lang'),
      css: cssPath(form),
    });
  }
  return out;
}

export function toLocator(r: RawControl): Locator {
  if (r.roleForLocator && r.name) return { role: r.roleForLocator, name: r.name, exact: true };
  if (r.testId) return { testId: r.testId };
  return { css: r.css };
}
