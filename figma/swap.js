// lmcap organize · swap: replace repeats of a component, and the layers the UI kit was built from, with instances of it, keeping each one's own text and
// pictures. An instance whose size differs from the original is removed again, so the screen never changes.
const DATA = __DATA__;
const TAG = 'lmcap';
const hex = (c) =>
  '#' +
  [c.r, c.g, c.b]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

// ---- structure signatures (keep in step with figma/swap.js)
const paint = (ps) =>
  Array.isArray(ps)
    ? ps
        .filter((p) => p.visible !== false)
        .map((p) =>
          p.type === 'SOLID'
            ? ((p.boundVariables && p.boundVariables.color && p.boundVariables.color.id) || hex(p.color)) +
              '@' +
              Math.round((p.opacity === undefined ? 1 : p.opacity) * 100)
            : p.type,
        )
        .join(',')
    : 'mixed';
function parts(n, kids, withPaint) {
  const p = [n.type, n.name.replace(/\d+/g, '#')];
  if (n.type === 'TEXT') p.push('t');
  else {
    const hugW = n.layoutSizingHorizontal === 'HUG' || n.layoutSizingHorizontal === 'FILL';
    const hugH = n.layoutSizingVertical === 'HUG' || n.layoutSizingVertical === 'FILL';
    p.push(hugW ? '~' : Math.round(n.width), hugH ? '~' : Math.round(n.height));
  }
  if ('layoutMode' in n)
    p.push(n.layoutMode, n.itemSpacing, n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft);
  if (withPaint && 'fills' in n) p.push(paint(n.fills));
  if (withPaint && 'strokes' in n)
    p.push(paint(n.strokes), n.strokeWeight === figma.mixed ? 'm' : n.strokeWeight);
  if ('cornerRadius' in n) p.push(typeof n.cornerRadius === 'number' ? Math.round(n.cornerRadius) : 'm');
  if (n.type === 'TEXT')
    p.push(
      n.textStyleId ||
        (n.fontName === figma.mixed ? 'm' : n.fontName.family + n.fontName.style + String(n.fontSize)),
    );
  p.push('[' + kids.join(';') + ']');
  return p.join('|');
}

const hot = (n) => !!n.getSharedPluginData(TAG, 'hotspot');
const MAX_DESC = 60;
const section = await figma.getNodeByIdAsync(DATA.componentsSection);
const have = new Map();
if (section)
  for (const c of section.findAll((x) => x.type === 'COMPONENT')) {
    const s = c.getSharedPluginData(TAG, 'sig');
    if (s) have.set(s, c);
  }
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);

const matches = [];
function walk(n) {
  const kids = [];
  let size = 1;
  let ok = true;
  if ('children' in n)
    for (const c of n.children) {
      if (hot(c)) continue;
      const r = walk(c);
      size += r.size;
      if (r.sig === null) ok = false;
      else kids.push(r.sig);
    }
  if (!ok || size > MAX_DESC + 1) return { size, sig: null };
  const sig = parts(n, kids, true);
  if (n.type === 'FRAME' && have.has(sig)) matches.push({ node: n, sig });
  return { size, sig };
}
for (const id of DATA.frameIds) {
  const f = await figma.getNodeByIdAsync(id);
  if (f) walk(f);
}

async function copyOverrides(a, b) {
  if (a.type === 'TEXT') {
    if (a.fontName === figma.mixed || b.fontName === figma.mixed) return false;
    await figma.loadFontAsync(a.fontName);
    await figma.loadFontAsync(b.fontName);
    b.characters = a.characters;
  } else if ('fills' in a && Array.isArray(a.fills) && a.fills.some((p) => p.type === 'IMAGE'))
    b.fills = a.fills;
  const ka = 'children' in a ? a.children.filter((c) => !hot(c)) : [];
  const kb = 'children' in b ? b.children : [];
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) if (!(await copyOverrides(ka[i], kb[i]))) return false;
  return true;
}

let swapped = 0;
let skipped = 0;
let reverted = 0;
const inMatch = (n) => {
  for (let p = n.parent; p; p = p.parent) if (matches.some((m) => m.node === p)) return true;
  return false;
};
for (const m of matches) {
  const node = m.node;
  if (node.removed || inMatch(node)) {
    skipped++;
    continue;
  }
  const parent = node.parent;
  const idx = parent.children.indexOf(node);
  const inst = have.get(m.sig).createInstance();
  parent.insertChild(idx, inst);
  const auto = parent.layoutMode && parent.layoutMode !== 'NONE';
  if (!auto || node.layoutPositioning === 'ABSOLUTE') {
    if (auto) inst.layoutPositioning = 'ABSOLUTE';
    inst.x = node.x;
    inst.y = node.y;
  } else
    for (const k of ['layoutSizingHorizontal', 'layoutSizingVertical'])
      try {
        if (node[k] && node[k] !== 'FIXED') inst[k] = node[k];
      } catch (e) {}
  let ok = false;
  try {
    ok = await copyOverrides(node, inst);
  } catch (e) {}
  if (ok && (Math.abs(inst.width - node.width) > 1 || Math.abs(inst.height - node.height) > 1)) ok = false;
  if (!ok) {
    inst.remove();
    reverted++;
    continue;
  }
  node.remove();
  swapped++;
}

// ---- UI kit: swap each layer the kit reported for a variant with an instance of that variant
let kitSwapped = 0;
if (DATA.kit && DATA.kit.length && DATA.componentsPageId) {
  const cp = await figma.getNodeByIdAsync(DATA.componentsPageId);
  await cp.loadAsync();
  const comps = new Map();
  for (const c of cp.findAll((x) => x.type === 'COMPONENT')) {
    const k = c.getSharedPluginData(TAG, 'kitVariant');
    if (k) comps.set(k, c);
  }
  const boxes = new Map();
  async function layers(frameId) {
    if (boxes.has(frameId)) return boxes.get(frameId);
    const frame = await figma.getNodeByIdAsync(frameId);
    const out = [];
    if (frame && frame.absoluteBoundingBox) {
      const f = frame.absoluteBoundingBox;
      const go = (n) => {
        for (const c of n.children || []) {
          if (hot(c) || c.type === 'INSTANCE') continue;
          const a = c.absoluteBoundingBox;
          if (a) out.push({ node: c, x: a.x - f.x, y: a.y - f.y, w: a.width, h: a.height });
          go(c);
        }
      };
      go(frame);
    }
    boxes.set(frameId, out);
    return out;
  }
  const mainText = (n) => {
    let best = null;
    for (const t of n.findAll((x) => x.type === 'TEXT'))
      if (
        !best ||
        (typeof t.fontSize === 'number' ? t.fontSize : 0) >
          (typeof best.fontSize === 'number' ? best.fontSize : 0)
      )
        best = t;
    return best;
  };
  const shape = (n) =>
    (n.children || [])
      .filter((c) => !hot(c))
      .map((c) => c.type + '[' + shape(c) + ']')
      .join(',');
  for (const u of DATA.kit) {
    const main = comps.get(u.set + '|' + u.variant);
    if (!main) continue;
    const tol = Math.max(3, 0.04 * Math.max(u.box.w, u.box.h));
    let node = null;
    let best = 1e9;
    for (const e of await layers(u.frameId)) {
      const sc = Math.max(
        Math.abs(e.x - u.box.x),
        Math.abs(e.y - u.box.y),
        Math.abs(e.w - u.box.w),
        Math.abs(e.h - u.box.h),
      );
      if (sc <= tol && sc < best - 0.5) {
        node = e.node;
        best = sc;
      }
    }
    if (!node || node.removed || node.type === 'INSTANCE' || shape(node) !== shape(main)) {
      skipped++;
      continue;
    }
    const parent = node.parent;
    const idx = parent.children.indexOf(node);
    const inst = main.createInstance();
    parent.insertChild(idx, inst);
    const auto = parent.layoutMode && parent.layoutMode !== 'NONE';
    if (!auto || node.layoutPositioning === 'ABSOLUTE') {
      if (auto) inst.layoutPositioning = 'ABSOLUTE';
      inst.x = node.x;
      inst.y = node.y;
    } else
      for (const k of ['layoutSizingHorizontal', 'layoutSizingVertical'])
        try {
          if (node[k] && node[k] !== 'FIXED') inst[k] = node[k];
        } catch (e) {}
    let ok = false;
    try {
      const set = main.parent;
      const defs = set && set.type === 'COMPONENT_SET' ? set.componentPropertyDefinitions || {} : {};
      const key = Object.keys(defs).find((k) => k.startsWith('Label#'));
      const own = mainText(node);
      if (key && own && own.fontName !== figma.mixed) {
        await figma.loadFontAsync(own.fontName);
        inst.setProperties({ [key]: own.characters });
      }
      ok = true;
      // every other text and picture keeps the layer's own content
      const a = node.findAll((x) => x.type === 'TEXT' && x !== own);
      const b = inst.findAll(
        (x) =>
          x.type === 'TEXT' && !(x.componentPropertyReferences && x.componentPropertyReferences.characters),
      );
      if (a.length === b.length)
        for (let i = 0; i < a.length && ok; i++) ok = await copyOverrides(a[i], b[i]);
    } catch (e) {
      ok = false;
    }
    if (ok && (Math.abs(inst.width - node.width) > 1 || Math.abs(inst.height - node.height) > 1)) ok = false;
    if (!ok) {
      inst.remove();
      reverted++;
      continue;
    }
    node.remove();
    kitSwapped++;
  }
}
return { swapped, skipped, reverted, kit: kitSwapped };
