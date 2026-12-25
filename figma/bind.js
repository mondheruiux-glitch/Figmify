// lmcap organize · bind: link layers to the tokens when the value is exactly the token's value.
// Nothing is bound on a near match, so the screens look the same. Safe to run again.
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
// A colour with a role for this use ("text", "fill"…) links to the role, otherwise to the plain colour.
const byHex = new Map();
for (const c of DATA.colors) {
  const key = c.use ? `${c.use}|${c.hex}` : c.hex;
  if (!byHex.has(key)) byHex.set(key, c.id);
}
const ICON = ['VECTOR', 'BOOLEAN_OPERATION'];
const useOf = (n, prop) =>
  n.type === 'TEXT' ? 'text' : ICON.includes(n.type) ? 'icon' : prop === 'fills' ? 'fill' : 'stroke';
const textKey = (family, style, size, lh, ls) => [family, style, size, lh, ls].join('|');
const byText = new Map(DATA.text.map((t) => [textKey(t.family, t.style, t.size, t.lh, t.ls), t]));
const byShadow = new Map(DATA.shadows.map((s) => [s.key, s.id]));
const vars = new Map();
async function variable(id) {
  if (!vars.has(id)) vars.set(id, await figma.variables.getVariableByIdAsync(id));
  return vars.get(id);
}
// Browsers lay out in fractions: 15.98 is 16. Anything further from a token keeps its own value.
const near = (list, x) =>
  list.filter((t) => Math.abs(t.v - x) <= DATA.near).sort((a, b) => Math.abs(a.v - x) - Math.abs(b.v - x))[0];
const count = {
  fills: [0, 0],
  strokes: [0, 0],
  spacing: [0, 0],
  radius: [0, 0],
  text: [0, 0],
  effects: [0, 0],
};
const misses = new Map();

async function bindPaints(n, prop) {
  if (!(prop in n) || !Array.isArray(n[prop]) || !n[prop].length) return;
  const original = n[prop];
  const next = [];
  let changed = false;
  for (const p of original) {
    if (p.type !== 'SOLID') {
      next.push(p);
      continue;
    }
    count[prop][1]++;
    if (p.boundVariables && p.boundVariables.color) {
      count[prop][0]++;
      next.push(p);
      continue;
    }
    const id = byHex.get(`${useOf(n, prop)}|${hex(p.color)}`) || byHex.get(hex(p.color));
    const v = id ? await variable(id) : null;
    if (!v) {
      misses.set(hex(p.color), (misses.get(hex(p.color)) || 0) + 1);
      next.push(p);
      continue;
    }
    next.push(figma.variables.setBoundVariableForPaint(p, 'color', v));
    count[prop][0]++;
    changed = true;
  }
  if (!changed) return;
  n[prop] = next;
  // Figma resets a paint's opacity to 1 when a variable is first bound to it (measured 2026-12-18): set it again.
  n[prop] = n[prop].map((p, i) =>
    original[i].opacity === undefined ? p : { ...p, opacity: original[i].opacity },
  );
}

async function bindNumbers(n, fields, list, key) {
  for (const field of fields) {
    const value = n[field];
    if (typeof value !== 'number' || value <= 0) continue;
    count[key][1]++;
    if (n.boundVariables && n.boundVariables[field]) {
      count[key][0]++;
      continue;
    }
    const t = near(list, r2(value));
    if (!t) continue;
    const v = await variable(t.id);
    if (!v) continue;
    n.setBoundVariable(field, v);
    count[key][0]++;
  }
}

let frames = 0;
for (const id of DATA.frameIds) {
  const f = await figma.getNodeByIdAsync(id);
  if (!f) continue;
  frames++;
  for (const n of f.findAll((x) => !x.getSharedPluginData('lmcap', 'hotspot'))) {
    await bindPaints(n, 'fills');
    await bindPaints(n, 'strokes');
    if ('layoutMode' in n && n.layoutMode !== 'NONE')
      await bindNumbers(
        n,
        ['itemSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'],
        DATA.space,
        'spacing',
      );
    if ('cornerRadius' in n && typeof n.cornerRadius === 'number' && n.cornerRadius > 0) {
      count.radius[1]++;
      const v = n.cornerRadius >= 999 ? 9999 : r2(n.cornerRadius);
      const t = near(DATA.radius, v);
      const corners = ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'];
      if (n.boundVariables && corners.every((c) => n.boundVariables[c])) count.radius[0]++;
      else if (t && (await variable(t.id))) {
        const rv = await variable(t.id);
        for (const c of corners) n.setBoundVariable(c, rv);
        count.radius[0]++;
      }
    }
    if (
      n.type === 'TEXT' &&
      n.fontName !== figma.mixed &&
      n.fontSize !== figma.mixed &&
      n.lineHeight !== figma.mixed &&
      n.letterSpacing !== figma.mixed
    ) {
      count.text[1]++;
      if (n.textStyleId && n.textStyleId !== figma.mixed) count.text[0]++;
      else {
        const size = r2(n.fontSize);
        const lh =
          n.lineHeight.unit === 'AUTO'
            ? null
            : r2(n.lineHeight.unit === 'PERCENT' ? (size * n.lineHeight.value) / 100 : n.lineHeight.value);
        const ls = r2(
          n.letterSpacing.unit === 'PERCENT' ? (size * n.letterSpacing.value) / 100 : n.letterSpacing.value,
        );
        const style = byText.get(textKey(n.fontName.family, n.fontName.style, size, lh, ls));
        if (style) {
          try {
            // The layer's own spelling of the font may not exist in Figma; the style has the real one.
            await figma.loadFontAsync(style.font);
            await n.setTextStyleIdAsync(style.id);
            count.text[0]++;
          } catch (e) {}
        }
      }
    }
    if ('effects' in n && Array.isArray(n.effects) && n.effects.some((e) => e.type === 'DROP_SHADOW')) {
      count.effects[1]++;
      const shown = n.effects.filter((e) => e.visible !== false && !(e.color && e.color.a === 0));
      if (n.effectStyleId) count.effects[0]++;
      else if (shown.length && shown.every((e) => e.type === 'DROP_SHADOW')) {
        const key = shown
          .map((e) =>
            [
              r2(e.offset.x),
              r2(e.offset.y),
              r2(e.radius),
              r2(e.spread || 0),
              hex(e.color),
              r2(e.color.a),
            ].join(','),
          )
          .join(';');
        const id3 = byShadow.get(key);
        if (id3) {
          await n.setEffectStyleIdAsync(id3);
          count.effects[0]++;
        }
      }
    }
  }
}
const unmatched = [...misses.entries()]
  .sort((a, b) => b[1] - a[1])
  .slice(0, 5)
  .map(([h]) => h);
return { frames, ...count, unmatched };
