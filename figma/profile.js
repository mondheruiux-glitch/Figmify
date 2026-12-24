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
const fonts = new Set(
  (await figma.listAvailableFontsAsync()).map((f) => `${f.fontName.family}|${f.fontName.style}`),
);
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
    const control =
      /^(button|link)/i.test(n.name) || /^(button|link)/i.test((n.parent && n.parent.name) || '');
    for (const [prop, kind] of [
      ['fills', n.type === 'TEXT' ? 'text' : 'fill'],
      ['strokes', 'stroke'],
    ]) {
      if (!(prop in n) || !Array.isArray(n[prop])) continue;
      for (const p of n[prop])
        if (p.type === 'SOLID' && p.visible !== false)
          bump(
            M.colors,
            hex(p.color),
            { hex: hex(p.color), text: 0, fill: 0, stroke: 0, control: 0 },
            (e) => {
              e[kind]++;
              if (control) e.control++;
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
    if ('effects' in n && Array.isArray(n.effects))
      for (const e of n.effects)
        if (e.type === 'DROP_SHADOW' && e.visible !== false) {
          const key = [
            r2(e.offset.x),
            r2(e.offset.y),
            r2(e.radius),
            r2(e.spread || 0),
            hex(e.color),
            r2(e.color.a),
          ].join(',');
          bump(M.shadows, key, {
            key,
            x: r2(e.offset.x),
            y: r2(e.offset.y),
            blur: r2(e.radius),
            spread: r2(e.spread || 0),
            hex: hex(e.color),
            alpha: r2(e.color.a),
          });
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
        installed: fonts.has(`${n.fontName.family}|${n.fontName.style}`),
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
