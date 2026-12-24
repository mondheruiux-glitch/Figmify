import type { UiEl, UiFacts, UiKind, UiParts, UiStyle, UiTraits } from '../design/kit-types.js';

/**
 * Page script for the UI kit. Self-contained: no imports at run time, no outer variables.
 *   op 'collect': list UI elements and icons; mark one element per group for the state probe.
 *   op 'read':    computed style of the element marked `probe` (used while a pseudo-state is forced).
 *   op 'clear':   remove the marks.
 * Reads layout and computed styles only. Never scrolls, clicks or types.
 */
export type UiPageArg = { op: 'collect' | 'read' | 'clear'; max?: number; probes?: number; probe?: number };
export function uiPage(o: UiPageArg): UiFacts & {
  style?: UiStyle | null;
} {
  const empty: UiFacts = { els: [], icons: [], states: {} };
  if (o.op === 'clear') {
    for (const e of Array.from(document.querySelectorAll('[data-lmcap-probe]')))
      e.removeAttribute('data-lmcap-probe');
    return empty;
  }
  const sx = window.scrollX;
  const sy = window.scrollY;
  const DESTRUCTIVE =
    /\b(delete|remove|log ?out|sign ?out|pay|purchase|buy now|checkout|unsubscribe|cancel (my )?(account|subscription))\b/i;
  const clean = (s: string | null | undefined, keep = /[^\p{L}\p{N} .,/&+'’-]/gu) =>
    (s ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(keep, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
  const shown = (el: Element) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return (
      cs.display !== 'none' &&
      cs.visibility !== 'hidden' &&
      Number(cs.opacity) > 0.05 &&
      r.width >= 4 &&
      r.height >= 4
    );
  };
  const hex = (c: string): string | null => {
    const m = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/.exec(c);
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
    return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
  };
  const px = (v: string) => Math.round(parseFloat(v) || 0);
  // What the element sits on: the first opaque background walking up, or 'image' when a picture is behind it.
  const backdropOf = (el: Element): string | null => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    for (let p = el.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return 'image';
      for (const pic of Array.from(p.querySelectorAll(':scope > img, :scope > video, :scope > picture'))) {
        const pr = pic.getBoundingClientRect();
        if (cx >= pr.left && cx <= pr.right && cy >= pr.top && cy <= pr.bottom) return 'image';
      }
      const c = hex(cs.backgroundColor);
      if (c) return c;
    }
    return hex(getComputedStyle(document.body).backgroundColor) ?? '#ffffff';
  };
  // The colours of the text inside the element, weighted by how many characters use each.
  const textColorsOf = (el: Element): string[] => {
    const count = new Map<string, number>();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let seen = 0;
    for (let n = walker.nextNode(); n && seen < 40; n = walker.nextNode(), seen++) {
      const host = n.parentElement;
      const len = (n.textContent ?? '').trim().length;
      if (!host || !len) continue;
      const c = hex(getComputedStyle(host).color);
      if (c) count.set(c, (count.get(c) ?? 0) + len);
    }
    return Array.from(count)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([c]) => c);
  };
  const styleOf = (el: Element): UiStyle => {
    const cs = getComputedStyle(el);
    const sides = ['top', 'right', 'bottom', 'left'].map((s) => ({
      w: px(cs.getPropertyValue(`border-${s}-width`)),
      c: hex(cs.getPropertyValue(`border-${s}-color`)),
    }));
    const wide = sides.reduce((a, b) => (b.w > a.w ? b : a));
    const h = el.getBoundingClientRect().height;
    const r = px(cs.borderTopLeftRadius);
    const ow = px(cs.outlineWidth);
    return {
      bg: hex(cs.backgroundColor),
      fg: hex(cs.color) ?? '#000000',
      border: wide.w > 0 ? wide.c : null,
      borderW: wide.w,
      radius: r >= h / 2 && r > 0 ? 9999 : r,
      family: cs.fontFamily.split(',')[0]!.replace(/["']/g, '').trim().slice(0, 40),
      weight: Number(cs.fontWeight) || 400,
      size: px(cs.fontSize),
      h: Math.round(h),
      padX: px(cs.paddingLeft),
      outline: cs.outlineStyle !== 'none' && ow > 0 ? `${hex(cs.outlineColor) ?? '#000000'} ${ow}` : null,
      underline: cs.textDecorationLine.includes('underline'),
      opacity: Math.round(Number(cs.opacity) * 100) / 100,
      backdrop: backdropOf(el),
      textColors: textColorsOf(el),
    };
  };
  if (o.op === 'read') {
    const el = document.querySelector(`[data-lmcap-probe="${o.probe}"]`);
    return { ...empty, style: el ? styleOf(el) : null };
  }

  const max = o.max ?? 300;
  const regionOf = (el: Element): UiEl['region'] => {
    let found: UiEl['region'] = 'body';
    for (let e: Element | null = el; e; e = e.parentElement) {
      const t = e.tagName.toLowerCase();
      const role = e.getAttribute('role');
      if (t === 'footer' || role === 'contentinfo') return 'footer';
      if (found === 'body') {
        if (t === 'nav' || role === 'navigation') found = 'nav';
        else if (t === 'header' || role === 'banner') found = 'header';
        else if (t === 'aside' || role === 'complementary') found = 'aside';
        else if (t === 'main' || role === 'main') found = 'main';
      }
    }
    return found;
  };
  // Class names stay in the page: only an 8-hex hash of them leaves it.
  const hash = (s: string) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0');
  };
  const groupOf = (kind: UiKind, el: Element) =>
    `${kind}:${hash([el.tagName, el.getAttribute('role') ?? '', ...Array.from(el.classList).sort()].join('.'))}`;
  const looksLikeButton = (s: UiStyle) =>
    (s.bg !== null || s.borderW > 0) && s.h >= 24 && s.h <= 72 && s.padX >= 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const boxOf = (el: Element) => {
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.left + sx),
      y: Math.round(r.top + sy),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  };
  const hslOf = (h: string) => {
    const r = parseInt(h.slice(1, 3), 16) / 255;
    const g = parseInt(h.slice(3, 5), 16) / 255;
    const b = parseInt(h.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const l = (mx + mn) / 2;
    const d = mx - mn;
    if (d === 0) return { h: 0, s: 0, l };
    const sat = d / (1 - Math.abs(2 * l - 1));
    const hue =
      mx === r
        ? ((g - b) / d + (g < b ? 6 : 0)) * 60
        : mx === g
          ? ((b - r) / d + 2) * 60
          : ((r - g) / d + 4) * 60;
    return { h: hue, s: sat, l };
  };
  const isRed = (h: string) => {
    const x = hslOf(h);
    return x.s > 0.5 && (x.h >= 345 || x.h <= 15) && x.l > 0.2 && x.l < 0.7;
  };
  const DANGER = /\b(delete|remove|unsubscribe|cancel (my )?(account|subscription))\b/i;
  const NUM = /^[\d.,%+k\s]{1,10}$/i;
  const NUM_CUR = /^[\d.,%+$€£k\s]{1,10}$/i;
  const isAvatar = (e: Element) => {
    const r = e.getBoundingClientRect();
    if (r.width < 24 || r.width > 96 || Math.abs(r.width - r.height) > 2) return false;
    const rad = getComputedStyle(e).borderTopLeftRadius;
    const v = parseFloat(rad) || 0;
    return rad.endsWith('%') ? v >= 40 : v >= r.width * 0.4;
  };
  const traitsOf = (kind: UiKind, el: Element, raw: string): UiTraits | undefined => {
    const t: UiTraits = {};
    if (kind === 'button' || kind === 'link' || kind === 'nav-item') {
      const icons = Array.from(el.querySelectorAll('svg, img')).filter(shown);
      const text = ((el as HTMLElement).innerText ?? '').trim();
      if (icons.length && !text) t.iconOnly = true;
      else if (icons.length) {
        const r = el.getBoundingClientRect();
        const mid = r.left + r.width / 2;
        const lead = icons.some(
          (i) => i.getBoundingClientRect().left + i.getBoundingClientRect().width / 2 < mid,
        );
        const trail = icons.some(
          (i) => i.getBoundingClientRect().left + i.getBoundingClientRect().width / 2 >= mid,
        );
        t.iconPos = lead && trail ? 'both' : lead ? 'leading' : 'trailing';
      }
    }
    if (kind === 'button') {
      const bg = hex(getComputedStyle(el).backgroundColor);
      if (DANGER.test(raw) || (bg && isRed(bg))) t.destructive = true;
    }
    if (kind === 'input') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      const kinds = ['search', 'password', 'email', 'date', 'number', 'tel', 'url'] as const;
      t.inputType =
        el.getAttribute('role') === 'searchbox'
          ? 'search'
          : (kinds as readonly string[]).includes(type)
            ? (type as UiTraits['inputType'])
            : 'text';
    }
    if (kind === 'card') {
      const text = (el as HTMLElement).innerText ?? '';
      if (Array.from(el.querySelectorAll('img')).some(shown)) t.hasImage = true;
      if (/[$€£]\s?\d/.test(text)) t.hasPrice = true;
      if (Array.from(el.querySelectorAll('img, [class*="avatar" i]')).some((a) => shown(a) && isAvatar(a)))
        t.hasAvatar = true;
      if (
        Array.from(el.querySelectorAll('*')).some(
          (c) =>
            !c.children.length &&
            NUM.test((c.textContent ?? '').trim()) &&
            /\d/.test(c.textContent ?? '') &&
            px(getComputedStyle(c).fontSize) >= 24,
        )
      )
        t.hasNumber = true;
      if (
        Array.from(el.querySelectorAll('svg')).some((v) => shown(v) && v.getBoundingClientRect().width <= 48)
      )
        t.hasIcon = true;
    }
    return Object.keys(t).length ? t : undefined;
  };
  const partsOf = (kind: UiKind, el: Element): UiParts | undefined => {
    if (kind !== 'input' && kind !== 'select' && kind !== 'textarea') return undefined;
    const p: UiParts = {};
    const lab = (el as HTMLInputElement).labels?.[0] ?? el.closest('label');
    if (lab && shown(lab)) p.label = boxOf(lab);
    const invalid = el.getAttribute('aria-invalid') === 'true';
    for (const id of (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)) {
      const t = document.getElementById(id);
      if (!t || !shown(t)) continue;
      if (invalid || t.getAttribute('role') === 'alert') p.error ??= boxOf(t);
      else p.helper ??= boxOf(t);
    }
    return Object.keys(p).length ? p : undefined;
  };

  const els: UiEl[] = [];
  const nodes: Element[] = []; // nodes[i] is the element of els[i]
  const taken = new Set<Element>();
  const add = (kind: UiKind, el: Element, flags: UiEl['flags'] = {}) => {
    if (els.length >= max || taken.has(el) || !shown(el)) return;
    taken.add(el);
    nodes.push(el);
    const r = el.getBoundingClientRect();
    const raw = clean(
      el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? (el as HTMLInputElement).placeholder,
    );
    els.push({
      kind,
      box: {
        x: Math.round(r.left + sx),
        y: Math.round(r.top + sy),
        w: Math.round(r.width),
        h: Math.round(r.height),
      },
      label: DESTRUCTIVE.test(raw) || kind === 'navbar' || kind === 'card' || kind === 'footer' ? '' : raw,
      group: groupOf(kind, el),
      region: regionOf(el),
      flags,
      style: styleOf(el),
      ...(() => {
        const traits = traitsOf(kind, el, raw);
        const parts = partsOf(kind, el);
        return { ...(traits ? { traits } : {}), ...(parts ? { parts } : {}) };
      })(),
    });
  };

  const navbar =
    document.querySelector('header, [role="banner"]') ?? document.querySelector('nav, [role="navigation"]');
  if (navbar) add('navbar', navbar);
  const foot = document.querySelector('footer, [role="contentinfo"]');
  if (foot) add('footer', foot);

  // More specific kinds first, so the generic pass below does not take their elements as plain buttons or links.
  const q = (sel: string) => Array.from(document.querySelectorAll(sel));
  const inChrome = (el: Element) => {
    const r = regionOf(el);
    return r === 'nav' || r === 'header' || r === 'footer';
  };
  for (const el of q('aside, nav, [role="navigation"], [role="complementary"]')) {
    const r = el.getBoundingClientRect();
    if (r.height > vh * 0.5 && r.width < vw * 0.4) add('sidebar', el);
  }
  for (const el of q('[aria-label*="breadcrumb" i], ol, ul')) {
    const items = Array.from(el.children).filter((c) => c.tagName === 'LI');
    const lastIsCurrent =
      items.length >= 2 &&
      (items[items.length - 1]!.getAttribute('aria-current') === 'page' ||
        !!items[items.length - 1]!.querySelector('[aria-current="page"]'));
    if (/breadcrumb/i.test(el.getAttribute('aria-label') ?? '') || lastIsCurrent) {
      // the label may sit on the <nav> around the list: the list is the component
      add('breadcrumb', el.tagName === 'NAV' ? (el.querySelector('ol, ul') ?? el) : el);
    }
  }
  for (const el of q('[aria-label*="pagination" i], [aria-label*="paging" i], nav, ul, ol')) {
    const nums = Array.from(el.querySelectorAll('a, button')).filter((c) =>
      /^\d+$/.test(((c as HTMLElement).innerText ?? '').trim()),
    );
    if (/pagination|paging/i.test(el.getAttribute('aria-label') ?? '') || nums.length >= 3)
      add('pagination', el);
  }
  for (const el of q('[aria-haspopup]:not([aria-haspopup="false"]), [aria-expanded]')) {
    const role = el.getAttribute('role');
    if (role === 'combobox' || role === 'tab' || role === 'switch') continue;
    if (el.tagName !== 'BUTTON' && role !== 'button' && el.tagName !== 'A') continue;
    const pop = el.hasAttribute('aria-haspopup') && el.getAttribute('aria-haspopup') !== 'false';
    if (pop || inChrome(el)) add('menu-toggle', el);
    else if (el.hasAttribute('aria-controls')) add('accordion', el);
  }
  for (const el of q('details')) if (el.querySelector(':scope > summary')) add('accordion', el);
  for (const el of q('[role="menu"], [role="listbox"]')) add('menu', el);
  for (const el of q('table')) if (el.querySelectorAll('tr').length >= 2) add('table', el);
  for (const el of q('ul, ol')) {
    if (el.getAttribute('role') === 'menu' || inChrome(el)) continue;
    if (Array.from(el.children).filter((c) => c.tagName === 'LI').length >= 3) add('list', el);
  }
  for (const el of q('a[href], button')) {
    if (!/\b(tag|chip|pill)s?\b/i.test(el.getAttribute('class') ?? '')) continue;
    const s = styleOf(el);
    if (s.bg && s.h <= 32 && (el as HTMLElement).innerText.trim().length <= 20) add('tag', el);
  }
  for (const el of q('img, [class*="avatar" i], [role="img"][aria-label*="avatar" i]'))
    if (isAvatar(el)) add('avatar', el);
  for (const el of q('progress, [role="progressbar"], meter')) add('progress', el);
  for (const el of q('span, div, p, strong, b, h1, h2, h3, h4, h5, h6, dd, dt')) {
    if (els.length >= max) break;
    if (el.children.length) continue;
    const t = (el.textContent ?? '').trim();
    if (!NUM_CUR.test(t) || !/\d/.test(t) || px(getComputedStyle(el).fontSize) < 20) continue;
    const p = el.parentElement;
    if (!p || p.children.length > 3) continue;
    const rest = (p.textContent ?? '').replace(t, '').trim();
    if (rest && rest.length <= 30) add('stat', p);
  }
  for (const el of q('[role="alert"], [role="status"], [aria-live]:not([aria-live="off"])'))
    if (((el as HTMLElement).innerText ?? '').trim()) add('alert', el);
  for (const el of q('[role="tooltip"]')) add('tooltip', el);
  for (const el of q('[aria-busy="true"]'))
    if (!((el as HTMLElement).innerText ?? '').trim()) add('skeleton', el);
  for (const el of q('main')) {
    const text = ((el as HTMLElement).innerText ?? '').trim();
    if (text && text.length <= 160 && el.querySelector('svg, img') && el.querySelector('h1, h2, h3, p'))
      add('empty', el);
  }
  for (const el of q('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')) {
    const r = el.getBoundingClientRect();
    const modal = el.getAttribute('aria-modal') === 'true' || el.tagName === 'DIALOG';
    const edge = (r.left <= 1 || r.right >= vw - 1) && r.height >= vh * 0.9 && r.width < vw * 0.6;
    if (edge) add('drawer', el);
    else if (!modal && r.width < vw * 0.4 && r.height < vh * 0.4) add('popover', el);
    else add('dialog', el);
  }

  for (const el of Array.from(
    document.querySelectorAll(
      'a[href], button, [role="button"], input:not([type="hidden"]), select, textarea, [role="tab"], [role="switch"]',
    ),
  )) {
    const tag = el.tagName;
    const role = el.getAttribute('role');
    const type = (el.getAttribute('type') ?? '').toLowerCase();
    const flags: UiEl['flags'] = {};
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true')
      flags.disabled = true;
    const cur = el.getAttribute('aria-current');
    if (cur && cur !== 'false') flags.current = true;
    if (el.getAttribute('aria-selected') === 'true') flags.selected = true;
    if ((el as HTMLInputElement).checked || el.getAttribute('aria-checked') === 'true') flags.checked = true;
    if (role === 'tab') add('tab', el, flags);
    else if (role === 'switch') add('switch', el, flags);
    else if (tag === 'SELECT') add('select', el, flags);
    else if (tag === 'TEXTAREA') add('textarea', el, flags);
    else if (tag === 'INPUT' && type === 'checkbox') add('checkbox', el, flags);
    else if (tag === 'INPUT' && type === 'radio') add('radio', el, flags);
    else if (tag === 'INPUT' && !['submit', 'button', 'reset', 'image'].includes(type)) {
      if (!(el as HTMLInputElement).value && (el as HTMLInputElement).placeholder) flags.placeholder = true;
      add('input', el, flags);
    } else if (tag === 'A') {
      const s = styleOf(el);
      const region = regionOf(el);
      const inBar = region === 'nav' || region === 'header';
      // A link painted like a button is still a nav item when it is flagged current or its siblings look alike.
      const alike = Array.from(el.parentElement?.children ?? []).filter(
        (c) => c !== el && c.tagName === 'A' && c.className === (el as HTMLElement).className,
      ).length;
      if (inBar && (flags.current || !looksLikeButton(s) || alike >= 2)) add('nav-item', el, flags);
      else if (looksLikeButton(s)) add('button', el, flags);
      else add('link', el, flags);
    } else add('button', el, flags);
  }

  // Badges: small painted pills with short text that are not controls.
  for (const el of Array.from(document.querySelectorAll('span, small, div, p, li'))) {
    if (els.length >= max) break;
    if (el.children.length > 1 || taken.has(el)) continue;
    const s = styleOf(el);
    const t = clean((el as HTMLElement).innerText);
    if (s.bg && s.radius >= 4 && s.h <= 30 && t && t.length <= 20) add('badge', el);
  }
  // Cards: painted, rounded boxes of card size with text, kept only when their group repeats.
  const byGroup = new Map<string, Element[]>();
  for (const el of Array.from(document.querySelectorAll('div, article, li, section'))) {
    const r = el.getBoundingClientRect();
    if (r.width < 160 || r.width > 640 || r.height < 100 || r.height > 900) continue;
    if (!((el as HTMLElement).innerText ?? '').trim()) continue;
    const s = styleOf(el);
    if ((s.bg === null && s.borderW === 0) || s.radius < 4) continue;
    const g = groupOf('card', el);
    byGroup.set(g, [...(byGroup.get(g) ?? []), el]);
  }
  for (const list of byGroup.values()) if (list.length >= 2) for (const el of list) add('card', el);

  // How loud each button is, from its own paint: a colourful fill is high, a plain fill or a border is medium,
  // padding alone is low, and a bare text button is none.
  for (const e of els) {
    if (e.kind !== 'button') continue;
    const st = e.style;
    let emphasis: NonNullable<UiTraits['emphasis']>;
    if (st.bg) {
      const x = hslOf(st.bg);
      emphasis = x.s > 0.25 && x.l > 0.1 && x.l < 0.9 ? 'high' : 'medium';
    } else if (st.borderW > 0) emphasis = 'medium';
    else emphasis = st.padX >= 8 ? 'low' : 'none';
    e.traits = { ...e.traits, emphasis };
  }

  // One mark per group for the state probe (cleared by op 'clear'). A current or selected item is a poor
  // sample: its own style hides the hover, so the first plain member of the group is used.
  const picked = new Map<string, number>();
  const probeKinds = new Set<UiKind>([
    'nav-item',
    'button',
    'link',
    'input',
    'select',
    'textarea',
    'tab',
    'checkbox',
    'radio',
    'switch',
  ]);
  els.forEach((e, i) => {
    if (!probeKinds.has(e.kind) || e.flags.disabled) return;
    const at = picked.get(e.group);
    const plain = !e.flags.current && !e.flags.selected;
    if (at === undefined || (plain && (els[at]!.flags.current || els[at]!.flags.selected)))
      picked.set(e.group, i);
  });
  let n = 0;
  for (const i of picked.values()) {
    if (n >= (o.probes ?? 24)) break;
    els[i]!.probe = n;
    nodes[i]!.setAttribute('data-lmcap-probe', String(n));
    n++;
  }

  // Icons: inline <svg> and <img> pointing at an svg, small enough to be icons or a logo.
  const icons: UiFacts['icons'] = [];
  for (const el of Array.from(document.querySelectorAll('svg, img'))) {
    if (icons.length >= 150) break;
    if (
      el.tagName === 'IMG' &&
      !/\.svg(\?|#|$)/i.test((el as HTMLImageElement).currentSrc || el.getAttribute('src') || '')
    )
      continue;
    if (el.tagName === 'svg' && el.parentElement?.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (!shown(el) || r.width > 240 || r.height > 96) continue;
    const title = el.querySelector('title')?.textContent;
    const name = clean(el.getAttribute('aria-label') ?? title ?? el.getAttribute('alt') ?? '');
    icons.push({
      box: {
        x: Math.round(r.left + sx),
        y: Math.round(r.top + sy),
        w: Math.round(r.width),
        h: Math.round(r.height),
      },
      name,
    });
  }
  return { els, icons, states: {} };
}
