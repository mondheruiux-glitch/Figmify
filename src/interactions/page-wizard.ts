/** Runs in the page. Self-contained: what the visible step asks for, and its Continue button. */
export interface WizardField {
  css: string;
  kind: 'text' | 'email' | 'tel' | 'url' | 'number' | 'date' | 'textarea' | 'select';
  hint: string;
  option: string;
}
export interface WizardStep {
  heading: string;
  /** Radio groups with nothing chosen yet. */
  groups: Array<{ options: Array<{ css: string; name: string }> }>;
  checks: string[];
  fields: WizardField[];
  files: string[];
  advance: { css: string; name: string; disabled: boolean } | null;
  /** Fields left empty on purpose (password, card, bank). */
  sensitive: string[];
  signIn: boolean;
  signature: string;
}

export function readWizardStep(patterns: { advance: string; sensitive: string }): WizardStep {
  const ADVANCE = new RegExp(patterns.advance, 'i');
  const SENSITIVE = new RegExp(patterns.sensitive, 'i');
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
  const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (el: Element) =>
    (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  const dialog = Array.from(
    document.querySelectorAll('dialog[open], [role="dialog"], [aria-modal="true"]'),
  ).find(visible);
  const root: ParentNode = dialog ?? document.body;
  const inside = (el: Element) => !el.closest('header, nav, footer') || Boolean(dialog);
  const all = (selector: string) => Array.from(root.querySelectorAll(selector)).filter(inside);

  const isRadio = 'input[type="radio"], [role="radio"]';
  const checked = (el: Element) =>
    (el as HTMLInputElement).checked === true || el.getAttribute('aria-checked') === 'true';
  // A styled radio is often a hidden input inside a visible label.
  const shown = (el: Element) => visible(el) || Boolean(el.closest('label') && visible(el.closest('label')!));
  const groupMap = new Map<Element | string, Element[]>();
  for (const el of all(isRadio).filter(shown)) {
    const key =
      el.getAttribute('name') && el.tagName === 'INPUT'
        ? `name:${el.getAttribute('name')}`
        : (el.closest('[role="radiogroup"], fieldset') ?? el.parentElement!);
    groupMap.set(key, [...(groupMap.get(key) ?? []), el]);
  }
  const groups = [...groupMap.values()]
    .filter((g) => !g.some(checked))
    .map((g) => ({ options: g.slice(0, 6).map((el) => ({ css: cssPath(el), name: nameOf(el) })) }));

  const checks = all('input[type="checkbox"][required], input[type="checkbox"][aria-required="true"]')
    .filter((el) => shown(el) && !checked(el))
    .map(cssPath);

  // Chips: a group of toggle buttons with none pressed (a category to pick).
  for (const group of all('[role="group"]')) {
    const toggles = Array.from(group.querySelectorAll('[aria-pressed]')).filter(visible);
    if (toggles.length > 1 && toggles.every((t) => t.getAttribute('aria-pressed') === 'false'))
      checks.push(cssPath(toggles[0]!));
  }

  const fields: WizardField[] = [];
  const sensitive: string[] = [];
  let signIn = false;
  for (const el of all('input, textarea, select').filter(visible)) {
    const input = el as HTMLInputElement;
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (/^(hidden|radio|checkbox|file|submit|button|reset|image|range|color|search)$/.test(type)) continue;
    if (input.disabled || input.readOnly) continue;
    const hint = [
      type,
      el.getAttribute('name'),
      el.id,
      el.getAttribute('autocomplete'),
      el.getAttribute('placeholder'),
      el.getAttribute('aria-label'),
      text(input.labels?.[0]),
      el.getAttribute('inputmode'),
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 200);
    if (type === 'password') signIn = true;
    if (SENSITIVE.test(hint)) {
      const label =
        text(input.labels?.[0]) ||
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        el.getAttribute('name');
      sensitive.push((label || type).slice(0, 40));
      continue;
    }
    let option = '';
    if (el.tagName === 'SELECT') {
      const sel = el as HTMLSelectElement;
      if (sel.value) continue;
      option = Array.from(sel.options).find((o) => o.value && !o.disabled)?.value ?? '';
      if (!option) continue;
    } else if (input.value) continue;
    const numeric = el.getAttribute('inputmode') === 'numeric' || el.getAttribute('inputmode') === 'decimal';
    const kind =
      el.tagName === 'SELECT'
        ? 'select'
        : el.tagName === 'TEXTAREA'
          ? 'textarea'
          : type === 'email' || type === 'tel' || type === 'url' || type === 'number' || type === 'date'
            ? type
            : numeric
              ? 'number'
              : 'text';
    fields.push({ css: cssPath(el), kind, hint, option });
  }

  const files = all('input[type="file"]')
    .filter((el) => (el as HTMLInputElement).files?.length === 0)
    // The input is usually hidden; its drop area is what shows.
    .filter((el) => Boolean(el.parentElement && visible(el.parentElement)))
    .map(cssPath);

  const button = all('button, input[type="submit"], input[type="button"], [role="button"]')
    .filter(visible)
    .find((el) => ADVANCE.test(nameOf(el) || (el as HTMLInputElement).value || ''));
  const advance = button
    ? {
        css: cssPath(button),
        name: nameOf(button),
        disabled: (button as HTMLButtonElement).disabled || button.getAttribute('aria-disabled') === 'true',
      }
    : null;

  const heading = text(
    Array.from(root.querySelectorAll('h1, h2, legend')).filter(inside).find(visible),
  ).slice(0, 60);
  const controls = all('input, textarea, select, button, [role="radio"]').filter(visible).map(cssPath);
  return {
    heading,
    groups,
    checks,
    fields,
    files,
    advance,
    sensitive,
    signIn,
    signature: `${heading}|${controls.join(',')}`,
  };
}

/** Runs in the page. Self-contained: buttons that open sign-in, or (inside a dialog) switch its view. */
export function collectAuthButtons(inDialog: boolean): Array<{ css: string; name: string }> {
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
  const want = inDialog
    ? /(forgot|reset).{0,12}password|create (an )?account|sign ?up|register|email (me )?(a )?code|one-time code/i
    : /^(sign ?in|log ?in|sign ?up|register|create (an )?account|join( now| free)?)$/i;
  const root: ParentNode | undefined = inDialog
    ? Array.from(document.querySelectorAll('dialog[open], [role="dialog"], [aria-modal="true"]')).find(
        visible,
      )
    : document;
  if (!root) return [];
  const out: Array<{ css: string; name: string }> = [];
  for (const el of Array.from(root.querySelectorAll('button, [role="button"], a[href="#"]'))) {
    const name = (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const submits =
      Boolean(el.closest('form')) && el.tagName === 'BUTTON' && el.getAttribute('type') !== 'button';
    if (!visible(el) || submits || !want.test(name) || out.some((o) => o.name === name)) continue;
    out.push({ css: cssPath(el), name: name.slice(0, 40) });
    if (out.length >= 4) break;
  }
  return out;
}
