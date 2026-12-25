// lmcap organize · profile: count the colours, text settings, spacing, radii and shadows the captured layers use.
// Read-only. Values are normalised the same way figma/bind.js matches them, so a count is what can be bound.
const DATA = __DATA__;
const hex = (c) =>
  '#' +
  [c.r, c.g, c.b]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const r2 = (v) => Math.round(v * 100) / 100;
const ROLE = [
  [/^heading ([1-6])/i, (m) => 'h' + m[1]],
  [/^button/i, () => 'button'],
  [/^link/i, () => 'link'],
  [/^label/i, () => 'label'],
  [/^(paragraph|list item)/i, () => 'body'],
];
function roleOf(n) {
  for (let p = n.parent; p && p.type !== 'PAGE' && p.type !== 'SECTION'; p = p.parent)
    for (const [re, f] of ROLE) {
      const m = re.exec(p.name);
      if (m) return f(m);
    }
  return 'text';
}

// ---- fonts. A captured name is often another spelling of the font: web-font loaders write "__Inter_a1b2c3",
// "Inter Variable" or "Inter Fallback", and a family says "SemiBold" where another says "Semi Bold".
const families = new Map(); // family → its styles
for (const { fontName: f } of await figma.listAvailableFontsAsync())
  families.set(f.family, [...(families.get(f.family) || []), f.style]);
const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const bySpelling = new Map();
for (const f of families.keys()) if (!bySpelling.has(plain(f))) bySpelling.set(plain(f), f);
function familyOf(raw) {
  if (families.has(raw)) return raw;
  const name = raw
    .split(/[,:]/)[0]
    .replace(/^[\s"']*_*/, '')
    .replace(/_[0-9a-f]{5,8}\b/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2') // geistSans → geist Sans
    .replace(/[_-]/g, ' ')
    .replace(/\b(variable|fallback|webfont|vf|var|\d+pt)\b/gi, '');
  return bySpelling.get(plain(name)) || bySpelling.get(plain(name.replace(/\bsans\s*$/i, ''))) || null;
}
const WEIGHTS = [
  [/thin|hairline/, 100],
  [/(extra|ultra)light/, 200],
  [/(semi|demi)bold|demi/, 600],
  [/(extra|ultra)bold|heavy/, 800],
  [/light/, 300],
  [/medium/, 500],
  [/bold/, 700],
  [/black/, 900],
  [/regular|normal|book|roman/, 400],
  [/[1-9]00/, 0],
];
/** Weight, slant and whatever else a style name says ("Condensed"). */
function readStyle(style) {
  let rest = plain(style);
  const italic = /italic|oblique/.test(rest);
  rest = rest.replace(/italic|oblique/, '');
  for (const [re, w] of WEIGHTS) {
    const m = re.exec(rest);
    if (m) return { weight: w || Number(m[0]), italic, rest: rest.replace(re, '') };
  }
  return { weight: 400, italic, rest };
}
function nearestStyle(family, style) {
  const want = readStyle(style);
  const off = (s) => {
    const x = readStyle(s);
    return (
      Math.abs(x.weight - want.weight) +
      (x.italic === want.italic ? 0 : 2000) +
      (x.rest === want.rest ? 0 : 1000)
    );
  };
  const best = [...families.get(family)].sort((a, b) => off(a) - off(b))[0];
  return { style: best, same: off(best) === 0 };
}
const matched = new Map();
/** The same font in Figma, or the nearest style to use in its place: of the family, else of Inter. */
function fontFor(name) {
  const key = `${name.family}|${name.style}`;
  if (!matched.has(key)) {
    const family = familyOf(name.family);
    const own = family && families.get(family).includes(name.style);
    const near = own
      ? { style: name.style, same: true }
      : family || families.has('Inter')
        ? nearestStyle(family || 'Inter', name.style)
        : null;
    matched.set(
      key,
      near
        ? { installed: !!family && near.same, font: { family: family || 'Inter', style: near.style } }
        : { installed: false },
    );
  }
  return matched.get(key);
}
const ICON = ['VECTOR', 'BOOLEAN_OPERATION'];
const isControl = (n) => !!n && /^(button|link)/i.test(n.name);
const M = { colors: new Map(), type: new Map(), space: new Map(), radius: new Map(), shadows: new Map() };
function bump(map, key, init, extra) {
  const e = map.get(key) || { ...init, n: 0 };
  e.n++;
  if (extra) extra(e);
  map.set(key, e);
}
let nodes = 0;
let frames = 0;
for (const id of DATA.frameIds) {
  const f = await figma.getNodeByIdAsync(id);
  if (!f) continue;
  frames++;
  for (const n of f.findAll((x) => !x.getSharedPluginData('lmcap', 'hotspot'))) {
    nodes++;
    const control = isControl(n) || isControl(n.parent);
    const icon = ICON.includes(n.type);
    for (const [prop, kind] of [
      ['fills', n.type === 'TEXT' ? 'text' : icon ? 'icon' : 'fill'],
      ['strokes', icon ? 'icon' : 'stroke'],
    ]) {
      if (!(prop in n) || !Array.isArray(n[prop])) continue;
      for (const p of n[prop])
        if (p.type === 'SOLID' && p.visible !== false)
          bump(
            M.colors,
            hex(p.color),
            {
              hex: hex(p.color),
              ...{ text: 0, fill: 0, stroke: 0, control: 0 },
              ...{ icon: 0, action: 0, onAction: 0, area: 0 },
            },
            (e) => {
              e[kind]++;
              if (control) e.control++;
              if (kind === 'fill') {
                if (isControl(n)) e.action++;
                e.area += Math.round(n.width * n.height * (p.opacity === undefined ? 1 : p.opacity));
              }
              if (kind === 'text' && control) e.onAction++;
            },
          );
    }
    if ('layoutMode' in n && n.layoutMode !== 'NONE')
      for (const v of [n.itemSpacing, n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft])
        if (typeof v === 'number' && v > 0) bump(M.space, r2(v), { v: r2(v) });
    if ('cornerRadius' in n && typeof n.cornerRadius === 'number' && n.cornerRadius > 0) {
      const v = n.cornerRadius >= 999 ? 9999 : r2(n.cornerRadius);
      bump(M.radius, v, { v });
    }
    if ('effects' in n && Array.isArray(n.effects)) {
      const shown = n.effects.filter((e) => e.visible !== false && !(e.color && e.color.a === 0));
      const layers = shown.map((e) =>
        e.type === 'DROP_SHADOW'
          ? {
              x: r2(e.offset.x),
              y: r2(e.offset.y),
              blur: r2(e.radius),
              spread: r2(e.spread || 0),
              hex: hex(e.color),
              alpha: r2(e.color.a),
            }
          : null,
      );
      // One elevation is the whole list: most sites draw one shadow in two layers.
      if (layers.length && layers.length <= 8 && layers.every(Boolean)) {
        const key = layers.map((l) => [l.x, l.y, l.blur, l.spread, l.hex, l.alpha].join(',')).join(';');
        bump(M.shadows, key, { key, ...layers[0], ...(layers.length > 1 ? { more: layers.slice(1) } : {}) });
      }
    }
    if (
      n.type === 'TEXT' &&
      n.fontName !== figma.mixed &&
      n.fontSize !== figma.mixed &&
      n.lineHeight !== figma.mixed &&
      n.letterSpacing !== figma.mixed
    ) {
      const size = r2(n.fontSize);
      const lh =
        n.lineHeight.unit === 'AUTO'
          ? null
          : r2(n.lineHeight.unit === 'PERCENT' ? (size * n.lineHeight.value) / 100 : n.lineHeight.value);
      const ls = r2(
        n.letterSpacing.unit === 'PERCENT' ? (size * n.letterSpacing.value) / 100 : n.letterSpacing.value,
      );
      const key = [n.fontName.family, n.fontName.style, size, lh, ls].join('|');
      bump(M.type, key, {
        family: n.fontName.family,
        style: n.fontName.style,
        size,
        lh,
        ls,
        role: roleOf(n),
        ...fontFor(n.fontName),
      });
    }
  }
}
const top = (map) => [...map.values()].sort((a, b) => b.n - a.n).slice(0, 200);
return {
  frames,
  nodes,
  colors: top(M.colors),
  type: top(M.type),
  space: top(M.space),
  radius: top(M.radius),
  shadows: top(M.shadows),
};
