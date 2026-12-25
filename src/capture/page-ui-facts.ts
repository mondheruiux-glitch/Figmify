import type { UiEl, UiFacts, UiKind, UiNode, UiParts, UiStyle, UiTraits } from '../design/kit-types.js';

/**
 * Page script for the UI kit. Self-contained: no imports at run time, no outer variables.
 *   op 'collect': list UI elements with the layers they are made of, and icons; mark one element per group for the
 *                 state probe.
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
  const clean = (s: string | null | undefined, drop = /[^\p{L}\p{N} .,/&+'’-]/gu, most = 40) =>
    (s ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(drop, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, most);
  const shown = (el: Element) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return (
      cs.display !== 'none' &&
      cs.visibility !== 'hidden' &&
      Number(cs.opacity) > 0.05 &&
      r.width >= 4 &&
      r.height >= 4 &&
      el.checkVisibility() // false inside a closed <details>, where everything still has a box
    );
  };
  // Browsers report newer colour functions (oklch, lab, color-mix) as written, so those are painted on one pixel.
  const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const colors = new Map<string, { hex: string; a: number }>();
  const colorOf = (c: string): { hex: string; a: number } => {
    const hit = colors.get(c);
    if (hit) return hit;
    const m = /^rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?\)$/.exec(c);
    let v = [0, 0, 0, 0];
    if (m) v = [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    else if (pixel && c && c !== 'none') {
      pixel.clearRect(0, 0, 1, 1);
      pixel.fillStyle = '#000';
      pixel.fillStyle = c;
      pixel.fillRect(0, 0, 1, 1);
      const d = pixel.getImageData(0, 0, 1, 1).data;
      v = [d[0]!, d[1]!, d[2]!, d[3]! / 255];
    }
    const out = {
      hex:
        '#' +
        v
          .slice(0, 3)
          .map((x) => x.toString(16).padStart(2, '0'))
          .join(''),
      a: v[3]!,
    };
    colors.set(c, out);
    return out;
  };
  const hex = (c: string): string | null => {
    const v = colorOf(c);
    return v.a < 0.5 ? null : v.hex;
  };
  /** The background, or the first colour of a gradient. */
  const bgOf = (cs: CSSStyleDeclaration): { hex: string; a: number } | null => {
    const own = colorOf(cs.backgroundColor);
    if (own.a >= 0.04) return own;
    const stop =
      /gradient\((?:[^(),]*,\s*)??((?:rgba?|oklch|oklab|lab|lch|hsla?|color)\([^)]*\)|#[0-9a-f]{3,8})/i.exec(
        cs.backgroundImage,
      );
    const first = stop ? colorOf(stop[1]!) : null;
    return first && first.a >= 0.04 ? first : null;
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
      // Text on a painted part of the element is read against that part, not against the element.
      let painted = false;
      for (let p: Element | null = host; p && p !== el; p = p.parentElement)
        if (hex(getComputedStyle(p).backgroundColor)) painted = true;
      if (painted) continue;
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
    const ground = bgOf(cs);
    return {
      bg: ground && ground.a >= 0.5 ? ground.hex : null,
      fg: hex(cs.color) ?? '#000000',
      border: wide.w > 0 ? wide.c : null,
      borderW: wide.c ? wide.w : 0,
      radius: r >= h / 2 && r > 0 ? 9999 : r,
      family: cs.fontFamily.split(',')[0]!.replace(/["']/g, '').trim().slice(0, 40),
      weight: Number(cs.fontWeight) || 400,
      size: px(cs.fontSize),
      h: Math.round(h),
      padX: px(cs.paddingLeft),
      // `auto` is the browser's own ring, which is two-coloured and shows on any background.
      outline:
        cs.outlineStyle !== 'none' && ow > 0
          ? `${hex(cs.outlineColor) ?? '#000000'} ${ow}${cs.outlineStyle === 'auto' ? ' auto' : ''}`
          : null,
      underline: cs.textDecorationLine.includes('underline'),
      opacity: Math.round(Number(cs.opacity) * 100) / 100,
      backdrop: backdropOf(el),
      textColors: textColorsOf(el),
    };
  };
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
  const nameOf = (el: Element) =>
    [el.tagName, el.getAttribute('role') ?? '', ...Array.from(el.classList).sort()].join('.');
  /** An element without classes gets its look from where it is: `.pages a` and `header a` are not alike. */
  const placeOf = (el: Element): string => {
    if (el.classList.length) return '';
    let p = el.parentElement;
    while (p && !p.classList.length && !/^(HEADER|FOOTER|NAV|ASIDE|MAIN|FORM|TABLE|BODY)$/.test(p.tagName))
      p = p.parentElement;
    return p ? `<${nameOf(p)}` : '';
  };
  const groupOf = (kind: UiKind, el: Element) => `${kind}:${hash(nameOf(el) + placeOf(el))}`;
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
    if (kind === 'nav-item' && inPages(el)) t.inPages = true;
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

  /** What a control looks like: the browser's own checkbox, or the painted box around a bare field. */
  const controlStyle = (kind: UiKind, el: Element): UiStyle => {
    const s = styleOf(el);
    if (kind === 'checkbox' || kind === 'radio') {
      const cs = getComputedStyle(el);
      if (el.tagName !== 'INPUT' || cs.appearance === 'none' || s.bg) return s;
      const on = (el as HTMLInputElement).checked;
      const accent = cs.accentColor === 'auto' ? '#0075ff' : (hex(cs.accentColor) ?? '#0075ff');
      return {
        ...s,
        bg: on && kind === 'checkbox' ? accent : '#ffffff',
        border: on ? accent : '#767676',
        borderW: 1,
        radius: kind === 'radio' ? 9999 : 2,
      };
    }
    return s;
  };
  /** A field without a fill and border of its own sits in a painted wrapper: the wrapper is the field people see. */
  const fieldBox = (el: Element): Element => {
    const own = styleOf(el);
    if (own.bg || own.borderW > 0) return el;
    let p = el.parentElement;
    for (let i = 0; p && i < 3; i++, p = p.parentElement) {
      const s = styleOf(p);
      if (s.h > 80 || p.querySelectorAll('input:not([type="hidden"]), select, textarea').length > 1) break;
      if (s.bg || s.borderW > 0) return shown(p) ? p : el;
    }
    return el;
  };
  if (o.op === 'read') {
    const el = document.querySelector(`[data-lmcap-probe="${o.probe}"]`);
    if (!el) return { ...empty, style: null };
    const type = (el.getAttribute('type') ?? '').toLowerCase();
    if (type === 'checkbox' || type === 'radio') return { ...empty, style: controlStyle(type, el) };
    if (!/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return { ...empty, style: styleOf(el) };
    const style = styleOf(fieldBox(el));
    return { ...empty, style: { ...style, outline: style.outline ?? styleOf(el).outline } };
  }

  const els: UiEl[] = [];
  const nodes: Array<Element | null> = []; // nodes[i] is the element of els[i]
  const taken = new Set<Element>();
  /** Elements made of other elements: their text is not a label. */
  const WHOLE: UiKind[] = [
    'navbar',
    'card',
    'footer',
    'card-row',
    'hero',
    'form',
    'search',
    'player',
    'sidebar',
    'table',
    'list',
    'dialog',
    'drawer',
  ];
  const add = (kind: UiKind, el: Element, flags: UiEl['flags'] = {}, thin = false) => {
    if (els.length >= max || taken.has(el) || (!thin && !shown(el))) return;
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
      label: DESTRUCTIVE.test(raw) || WHOLE.includes(kind) ? '' : raw,
      group: groupOf(kind, el),
      region: regionOf(el),
      flags,
      style: controlStyle(kind, el),
      ...(() => {
        const traits = traitsOf(kind, el, raw);
        const parts = partsOf(kind, el);
        return { ...(traits ? { traits } : {}), ...(parts ? { parts } : {}) };
      })(),
    });
  };

  /** Fields: what they are comes from the control, what they look like from the box people see. */
  const addField = (kind: 'input' | 'select' | 'textarea', el: Element, flags: UiEl['flags']) => {
    const box = fieldBox(el);
    if (el.getAttribute('aria-invalid') === 'true') flags.invalid = true;
    const n = els.length;
    add(kind, el, flags);
    if (els.length === n || box === el) return;
    const e = els[n]!;
    const inner = e.style;
    e.box = boxOf(box);
    e.style = { ...styleOf(box), fg: inner.fg, family: inner.family, weight: inner.weight, size: inner.size };
    nodes[n] = box;
    controls.set(n, el);
    taken.add(box);
  };
  const controls = new Map<number, Element>();
  const logos = new Set<Element>();
  const inPages = (el: Element) => els.some((e, i) => e.kind === 'pagination' && nodes[i]!.contains(el));

  // Without a <header> the first navigation that runs across the page is the top bar; a column of links is a sidebar.
  const navbar =
    document.querySelector('header, [role="banner"]') ??
    Array.from(document.querySelectorAll('nav, [role="navigation"]')).find(
      (n) => n.getBoundingClientRect().width >= vw * 0.4 && !n.closest('aside, footer'),
    );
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
  for (const el of q('[role="menuitem"], [role="option"]')) add('menu-item', el);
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
    const few = el.querySelectorAll('a, button, input, select, textarea').length <= 2;
    if (
      text &&
      text.length <= 160 &&
      few &&
      el.querySelector('svg, img') &&
      el.querySelector('h1, h2, h3, p')
    )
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

  for (const el of q('hr, [role="separator"]')) {
    const r = el.getBoundingClientRect();
    if (Math.min(r.width, r.height) <= 3 && Math.max(r.width, r.height) >= 8) add('divider', el, {}, true);
  }

  for (const el of q(
    'a[href], button, [role="button"], input:not([type="hidden"]), select, textarea, [role="tab"], [role="switch"], [role="checkbox"], [role="radio"]',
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
    else if (role === 'checkbox' || role === 'radio') add(role, el, flags);
    else if (tag === 'SELECT') addField('select', el, flags);
    else if (tag === 'TEXTAREA') addField('textarea', el, flags);
    else if (tag === 'INPUT' && type === 'checkbox') add('checkbox', el, flags);
    else if (tag === 'INPUT' && type === 'radio') add('radio', el, flags);
    else if (tag === 'INPUT' && !['submit', 'button', 'reset', 'image'].includes(type)) {
      if (!(el as HTMLInputElement).value && (el as HTMLInputElement).placeholder) flags.placeholder = true;
      addField('input', el, flags);
    } else if (tag === 'A') {
      const s = styleOf(el);
      const region = regionOf(el);
      // Page numbers and the steps of a breadcrumb are links in their own component.
      const inTrail = els.some(
        (e, i) => (e.kind === 'breadcrumb' || e.kind === 'pagination') && nodes[i]!.contains(el),
      );
      // The logo is no menu item: it stays a layer of its bar.
      const home = new URL((el as HTMLAnchorElement).href, location.href);
      const chrome = region === 'nav' || region === 'header' || region === 'footer';
      const siblings = Array.from(el.parentElement?.children ?? []).filter(
        (c) => c !== el && c.tagName === 'A',
      );
      const isLogo =
        chrome &&
        !flags.current &&
        home.origin === location.origin &&
        (/logo|brand/i.test(`${el.id} ${el.getAttribute('class') ?? ''}`) ||
          (home.pathname === '/' && !siblings.length && !el.closest('li')));
      if (isLogo) {
        logos.add(el);
        continue;
      }
      const inBar = !inTrail && (region === 'nav' || region === 'header');
      // A link painted like a button is still a nav item when it is flagged current or its siblings look alike.
      const alike = Array.from(el.parentElement?.children ?? []).filter(
        (c) => c !== el && c.tagName === 'A' && c.className === (el as HTMLElement).className,
      ).length;
      if (inPages(el)) add('nav-item', el, flags);
      else if (inBar && (flags.current || !looksLikeButton(s) || alike >= 2)) add('nav-item', el, flags);
      else if (looksLikeButton(s)) add('button', el, flags);
      else add('link', el, flags);
    } else add(inPages(el) ? 'nav-item' : 'button', el, flags);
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

  // What holds several cards side by side is a row of cards, also when it is written as a list.
  const rows = new Map<Element, number>();
  els.forEach((e, i) => {
    const p = e.kind === 'card' ? nodes[i]!.parentElement : null;
    const holder = p && p.children.length === 1 ? p.parentElement : p;
    if (holder) rows.set(holder, (rows.get(holder) ?? 0) + 1);
  });
  for (const [el, n] of rows) {
    if (n < 2) continue;
    const at = nodes.indexOf(el);
    if (at >= 0 && els[at]!.kind === 'list') els[at]!.kind = 'card-row';
    else add('card-row', el);
  }

  const FIELDS = 'input:not([type="hidden"]), select, textarea';
  for (const el of q('form, [role="search"], [role="form"]')) {
    const fields = Array.from(el.querySelectorAll(FIELDS)).filter(shown);
    if (!fields.length) continue;
    const search =
      el.getAttribute('role') === 'search' ||
      (fields.length === 1 && fields[0]!.getAttribute('type') === 'search');
    if (search) add('search', el);
    else if (fields.length >= 2 || el.querySelector('button, [type="submit"]')) add('form', el);
  }
  const h1 = q('h1').find(shown);
  for (let p = h1?.parentElement; p && p !== document.body && p.tagName !== 'MAIN'; p = p.parentElement) {
    const r = p.getBoundingClientRect();
    if (r.height > vh * 1.3) break;
    if (r.height < 240 || r.width < vw * 0.6 || !p.querySelector('a[href], button')) continue;
    add('hero', p);
    break;
  }
  for (const el of q('video, audio[controls]')) {
    const r = el.getBoundingClientRect();
    let best = el;
    for (let p = el.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
      const b = p.getBoundingClientRect();
      if (b.width * b.height > r.width * r.height * 1.4 + 60000) break;
      if (p.querySelector('button')) best = p;
    }
    if (r.width >= 160) add('player', best);
  }

  // A field with its label and help text, when one element holds just those.
  els.slice().forEach((e, i) => {
    if (!e.parts?.label || els.length >= max) return;
    const control = controls.get(i) ?? nodes[i]!;
    const lab = (control as HTMLInputElement).labels?.[0] ?? control.closest('label');
    let wrap: Element | null = control;
    while (wrap && !(lab && wrap.contains(lab))) wrap = wrap.parentElement;
    if (!wrap || wrap.querySelectorAll(FIELDS).length !== 1 || wrap.querySelector('button')) return;
    if (/^(FORM|MAIN|BODY)$/.test(wrap.tagName)) return;
    add('field', wrap, e.flags);
  });

  // ---- the layers of each element, as they are laid out: what the components are drawn from
  const index = new Map<Element, number>();
  nodes.forEach((n, i) => n && index.set(n, i));
  const paint = (c: string): string | undefined => {
    const v = colorOf(c);
    if (v.a < 0.04) return undefined;
    return v.a > 0.98 ? v.hex : `${v.hex}@${Math.round(v.a * 100)}`;
  };
  const paintOf = (el: Element): Partial<UiNode> => {
    const cs = getComputedStyle(el);
    const out: Partial<UiNode> = {};
    const ground = bgOf(cs);
    if (ground) out.bg = ground.a > 0.98 ? ground.hex : `${ground.hex}@${Math.round(ground.a * 100)}`;
    const w = ['top', 'right', 'bottom', 'left'].map((s) =>
      paint(cs.getPropertyValue(`border-${s}-color`)) ? px(cs.getPropertyValue(`border-${s}-width`)) : 0,
    );
    if (Math.max(...w) > 0) {
      const side = ['top', 'right', 'bottom', 'left'][w.indexOf(Math.max(...w))]!;
      out.bd = paint(cs.getPropertyValue(`border-${side}-color`))!;
      out.bw = w.every((x) => x === w[0]) ? w[0]! : (w as [number, number, number, number]);
    }
    const r = px(cs.borderTopLeftRadius);
    const b = el.getBoundingClientRect();
    if (r > 0) out.r = r >= Math.min(b.height, b.width) / 2 ? 9999 : r;
    if (cs.boxShadow !== 'none') {
      const layers = cs.boxShadow
        .split(/,(?![^(]*\))/)
        .filter((l) => !/inset/.test(l))
        .flatMap((l) => {
          const c = /(?:rgba?|oklch|oklab|lab|lch|color)\([^)]*\)/.exec(l);
          const n = (l.replace(c?.[0] ?? '', '').match(/-?[\d.]+px/g) ?? []).map(parseFloat);
          const v = colorOf(c?.[0] ?? '#000');
          return v.a > 0.01 && n.length >= 3 && n.some((x) => x !== 0)
            ? [[n[0]!, n[1]!, n[2]!, n[3] ?? 0, v.hex, Math.round(v.a * 100) / 100] as const]
            : [];
        });
      if (layers.length) out.sh = layers.slice(0, 4).map((l) => [...l]);
    }
    return out;
  };
  const painted = (p: Partial<UiNode>) => !!(p.bg || p.bd || p.sh);
  const HINT: Record<string, string> = {
    H1: 'heading',
    H2: 'heading',
    H3: 'heading',
    H4: 'heading',
    H5: 'heading',
    H6: 'heading',
    P: 'body',
    LABEL: 'label',
    LEGEND: 'label',
    SMALL: 'caption',
    TIME: 'caption',
    FIGCAPTION: 'caption',
    NAV: 'nav',
    UL: 'list',
    OL: 'list',
    LI: 'item',
    TR: 'row',
    TD: 'cell',
    TH: 'cell',
    FORM: 'form',
    HEADER: 'header',
    FOOTER: 'footer',
  };
  const rel = (r: DOMRect): UiNode['b'] => [
    Math.round((r.left + sx) * 10) / 10,
    Math.round((r.top + sy) * 10) / 10,
    Math.round(r.width * 10) / 10,
    Math.round(r.height * 10) / 10,
  ];
  const textNode = (from: Node, to: Node, el: Element): UiNode | null => {
    const range = document.createRange();
    range.setStartBefore(from);
    range.setEndAfter(to);
    const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5);
    const cs = getComputedStyle(el);
    let text = clean(range.toString(), /[\u200b\ufeff]/g, 200);
    if (!rects.length || !text) return null;
    if (cs.textTransform === 'uppercase') text = text.toUpperCase();
    if (cs.textTransform === 'capitalize') text = text.replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    if (DESTRUCTIVE.test(text)) text = 'Label';
    const size = Math.round(parseFloat(cs.fontSize) * 10) / 10;
    const lh =
      cs.lineHeight === 'normal' ? Math.round(size * 1.2) : Math.round(parseFloat(cs.lineHeight) * 10) / 10;
    const left = Math.min(...rects.map((r) => r.left));
    const right = Math.max(...rects.map((r) => r.right));
    const top = Math.min(...rects.map((r) => r.top));
    const bottom = Math.max(...rects.map((r) => r.bottom));
    const lines = Math.max(1, Math.round((bottom - top) / lh));
    const h = lines * lh;
    // A text of several lines is as wide as the room it wraps in, not as its longest line.
    const whole = lines > 1 && from === el.firstChild && to === el.lastChild && cs.display !== 'inline';
    const room = el.getBoundingClientRect();
    // The letters sit half a pixel off the middle of their line: from the top of its element the line starts on a
    // whole pixel, so that a gap of 6 does not read as 7.
    const down = Math.round((top + bottom - h) / 2 - room.top);
    const inset = (s: string) =>
      parseFloat(cs.getPropertyValue(`padding-${s}`)) + parseFloat(cs.getPropertyValue(`border-${s}-width`));
    const start = whole ? room.left + inset('left') : left;
    const wide = whole ? room.width - inset('left') - inset('right') : right - left;
    const out: UiNode = {
      t: 'text',
      b: rel(new DOMRect(start, room.top + down, wide, h)),
      s: text,
      f: [
        size,
        Number(cs.fontWeight) || 400,
        lh,
        cs.fontFamily.split(',')[0]!.replace(/["']/g, '').trim().slice(0, 40),
      ],
      c: paint(cs.color) ?? '#000000',
    };
    if (lines > 1) out.n = lines;
    if (cs.textAlign === 'center') out.al = 'center';
    else if (cs.textAlign === 'right' || cs.textAlign === 'end') out.al = 'right';
    if (cs.textDecorationLine.includes('underline')) out.u = 1;
    return out;
  };
  const PICTURE = /^(IMG|VIDEO|CANVAS|PICTURE|IFRAME|OBJECT|EMBED)$/;
  const CONTROL = /^(INPUT|SELECT|TEXTAREA|PROGRESS|METER)$/;
  const tintOf = (el: Element): string | undefined => {
    const seen = new Set<string>();
    for (const s of Array.from(
      el.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse, use, text'),
    )) {
      const cs = getComputedStyle(s);
      for (const c of [cs.fill, cs.stroke])
        if (c && c !== 'none' && !c.startsWith('url')) seen.add(paint(c) ?? '');
    }
    seen.delete('');
    return seen.size === 1 ? [...seen][0] : undefined;
  };
  let left = 0;
  /** Only text, in one style of layout: bold words and links inside a sentence stay part of it. */
  const isText = (el: Element) =>
    !!(el.textContent ?? '').trim() &&
    Array.from(el.querySelectorAll('*')).every(
      (d) =>
        d.tagName === 'BR' ||
        (!index.has(d) &&
          getComputedStyle(d).fontSize === getComputedStyle(el).fontSize &&
          !PICTURE.test(d.tagName) &&
          !CONTROL.test(d.tagName) &&
          d.tagName.toLowerCase() !== 'svg' &&
          getComputedStyle(d).display === 'inline' &&
          !painted(paintOf(d))),
    );
  const layersOf = (el: Element, root: DOMRect, depth: number): UiNode[] => {
    if (isText(el)) {
      const t = textNode(el.firstChild!, el.lastChild!, el);
      const h = logos.has(el) ? 'logo' : HINT[el.tagName];
      return t ? [{ ...t, ...(h ? { h } : {}) }] : [];
    }
    const out: UiNode[] = [];
    for (const c of Array.from(el.childNodes)) {
      if (left <= 0) break;
      const n =
        c.nodeType === Node.TEXT_NODE
          ? (c.textContent ?? '').trim()
            ? textNode(c, c, el)
            : null
          : c.nodeType === Node.ELEMENT_NODE
            ? layerOf(c as Element, root, depth + 1)
            : null;
      if (!n) continue;
      // Slides and panels parked outside the element are not part of what it shows.
      const [x, y, w, h] = n.b;
      if (
        x - sx >= root.right - 1 ||
        y - sy >= root.bottom - 1 ||
        x - sx + w <= root.left + 1 ||
        y - sy + h <= root.top + 1
      )
        continue;
      left--;
      out.push(n);
    }
    return out;
  };
  const layerOf = (el: Element, root: DOMRect, depth: number): UiNode | null => {
    const r = el.getBoundingClientRect();
    const own = index.get(el);
    const hint = logos.has(el) ? 'logo' : HINT[el.tagName];
    const p = paintOf(el);
    if (Math.min(r.width, r.height) < 4) {
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || !el.checkVisibility()) return null;
      const c = p.bg ?? p.bd;
      if (c && Math.max(r.width, r.height) >= 8 && Math.min(r.width, r.height) >= 0.5)
        return { t: 'line', b: rel(r), c };
      // A wrapper of floated or absolute layers has no height of its own.
      if (!el.children.length || cs.overflow !== 'visible' || Number(cs.opacity) <= 0.05) return null;
      const inside = wrapOf(el, root, depth);
      return inside && hint && !inside.h ? { ...inside, h: hint } : inside;
    }
    if (!shown(el)) return getComputedStyle(el).display === 'contents' ? wrapOf(el, root, depth) : null;
    if (own !== undefined) return { t: 'ref', b: rel(r), e: own };
    if (el.tagName.toLowerCase() === 'svg') {
      const c = tintOf(el);
      return { t: r.width > 96 ? 'image' : 'icon', b: rel(r), ...(c ? { c } : {}) };
    }
    if (PICTURE.test(el.tagName)) {
      const src = (el as HTMLImageElement).currentSrc || el.getAttribute('src') || '';
      const small = /\.svg(\?|#|$)/i.test(src) && r.width <= 96 && r.height <= 96;
      return { t: small ? 'icon' : 'image', b: rel(r), ...(p.r ? { r: p.r } : {}) };
    }
    if (CONTROL.test(el.tagName)) return { t: 'box', b: rel(r), ...p, k: [] };
    const k = depth > 12 ? [] : layersOf(el, root, depth);
    if (/url\(/.test(getComputedStyle(el).backgroundImage))
      k.unshift({ t: 'image', b: rel(r), ...(p.r ? { r: p.r } : {}) });
    if (!painted(p)) {
      if (!k.length) return null;
      // A wrapper around one layer adds nothing.
      if (k.length === 1) return hint && !k[0]!.h ? { ...k[0]!, h: hint } : k[0]!;
    }
    return { t: 'box', b: rel(r), ...p, ...(hint ? { h: hint } : {}), k };
  };
  const wrapOf = (el: Element, root: DOMRect, depth: number): UiNode | null => {
    const k = layersOf(el, root, depth);
    if (k.length < 2) return k[0] ?? null;
    const x = Math.min(...k.map((n) => n.b[0]));
    const y = Math.min(...k.map((n) => n.b[1]));
    const w = Math.max(...k.map((n) => n.b[0] + n.b[2])) - x;
    const h = Math.max(...k.map((n) => n.b[1] + n.b[3])) - y;
    return { t: 'box', b: [x, y, w, h], k };
  };
  /** The words in a field: its placeholder or its chosen option. What someone typed is never read. */
  const fieldText = (el: Element): UiNode | null => {
    const input = el as HTMLInputElement;
    const cs = getComputedStyle(el);
    const words =
      el.tagName === 'SELECT'
        ? ((el as HTMLSelectElement).selectedOptions[0]?.textContent ?? '')
        : input.value
          ? ''
          : input.placeholder;
    const s = clean(words, /[\u200b\ufeff]/g, 60) || (input.value ? 'Text' : '');
    const r = el.getBoundingClientRect();
    const size = Math.round(parseFloat(cs.fontSize) * 10) / 10;
    const lh =
      cs.lineHeight === 'normal' ? Math.round(size * 1.2) : Math.round(parseFloat(cs.lineHeight) * 10) / 10;
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    const top =
      el.tagName === 'TEXTAREA'
        ? r.top + parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth)
        : r.top + (r.height - lh) / 2;
    const ghost = !input.value && el.tagName !== 'SELECT';
    return {
      t: 'text',
      b: rel(new DOMRect(r.left + pad, top, Math.max(8, r.width - 2 * pad), lh)),
      s: s || 'Placeholder',
      f: [
        size,
        Number(cs.fontWeight) || 400,
        lh,
        cs.fontFamily.split(',')[0]!.replace(/["']/g, '').trim().slice(0, 40),
      ],
      c: paint((ghost ? getComputedStyle(el, '::placeholder') : cs).color) ?? '#000000',
      h: 'field',
    };
  };
  const drawn = new Map<string, number>();
  els.forEach((e, i) => {
    const el = nodes[i];
    if (!el) return;
    // A selected one looks different from the others of its group.
    const like = `${e.group}|${JSON.stringify(e.flags)}|${e.style.bg}|${e.style.h}`;
    const n = drawn.get(like) ?? 0;
    // Look-alikes are drawn from the first ones; cards keep their own words when they are shown in a row.
    if (n >= (e.kind === 'card' ? 12 : 4)) return;
    drawn.set(like, n + 1);
    left = 90;
    const r = el.getBoundingClientRect();
    const self = index.get(el);
    index.delete(el);
    const p = paintOf(el);
    let k: UiNode[] = [];
    const control = controls.get(i) ?? (CONTROL.test(el.tagName) ? el : null);
    if (e.kind === 'input' || e.kind === 'select' || e.kind === 'textarea') {
      const t = control ? fieldText(control) : null;
      k =
        control === el || !control ? [] : layersOf(el, r, 0).filter((x) => x.t === 'icon' || x.t === 'text');
      if (t) k.push(t);
      if (e.kind === 'select' && !k.some((x) => x.t === 'icon' && x.b[0] > (t?.b[0] ?? 0)))
        k.push({
          t: 'mark',
          b: [Math.round(r.right + sx - 28), Math.round(r.top + sy + r.height / 2 - 8), 16, 16],
          h: 'chevron',
        });
    } else if (el.tagName === 'PROGRESS' || el.tagName === 'METER') {
      const m = el as HTMLProgressElement;
      const share = m.max > 0 ? Math.max(0, Math.min(1, m.value / m.max)) : 0;
      const b = rel(r);
      k = [{ t: 'box', b: [b[0], b[1], Math.round(b[2] * share), b[3]], bg: '#0075ff', r: 9999, k: [] }];
      if (!p.bg) p.bg = '#efefef';
    } else if (PICTURE.test(el.tagName)) k = [{ t: 'image', b: rel(r), ...(p.r ? { r: p.r } : {}) }];
    else if (el.tagName.toLowerCase() !== 'svg') k = layersOf(el, r, 0);
    if (self !== undefined) index.set(el, self);
    e.tree = { t: 'box', b: rel(r), ...p, ...(HINT[el.tagName] ? { h: HINT[el.tagName]! } : {}), k };
  });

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
    'menu-item',
    'tag',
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
    (controls.get(i) ?? nodes[i])!.setAttribute('data-lmcap-probe', String(n));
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
