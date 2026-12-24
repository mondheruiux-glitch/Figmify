// lmcap organize · components (the "Patterns" section): find UI that repeats across the captured screens (same structure, text and
// pictures ignored) and build main components, with variant sets for look-alikes that differ only in colour.
// Never deletes a component: a rerun reuses the ones it made, found by the signature stored on each.
const DATA = __DATA__;
const TAG = 'lmcap';
const INK = { r: 0.07, g: 0.07, b: 0.08 };
const MUTED = { r: 0.42, g: 0.43, b: 0.47 };
const solid = (c) => [{ type: 'SOLID', color: c }];
const REG = { family: 'Inter', style: 'Regular' };
let BOLD = { family: 'Inter', style: 'Semi Bold' };
await figma.loadFontAsync(REG);
try {
  await figma.loadFontAsync(BOLD);
} catch (e) {
  BOLD = REG;
}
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

// ---- walk the frames once: size, signature and candidates
const MAX_DESC = 60;
const groups = new Map();
let screens = 0;
const hot = (n) => !!n.getSharedPluginData(TAG, 'hotspot');
function walk(n, depth) {
  // A layer the UI kit already turned into a component counts as a fixed piece, never as a pattern of its own.
  const kitKey = n.getSharedPluginData(TAG, 'kit');
  if (kitKey) return { size: 1, leaf: true, sig: 'KIT:' + kitKey, shape: 'KIT' };
  const kids = [];
  const shapes = [];
  let size = 1;
  let leaf = n.type === 'TEXT' || n.type === 'VECTOR';
  let ok = true;
  if ('children' in n)
    for (const c of n.children) {
      if (hot(c)) continue;
      const r = walk(c, depth + 1);
      size += r.size;
      leaf = leaf || r.leaf;
      if (r.sig === null) ok = false;
      else {
        kids.push(r.sig);
        shapes.push(r.shape);
      }
    }
  if (!ok || size > MAX_DESC + 1) return { size, leaf, sig: null, shape: null };
  const sig = parts(n, kids, true);
  const shape = parts(n, shapes, false);
  // Tiny pieces without text (icon fragments) are not patterns: the Icons section has the real icons.
  const tinyGraphic = n.width < 48 && n.height < 48 && (!n.findOne || !n.findOne((x) => x.type === 'TEXT'));
  if (
    depth > 0 &&
    n.type === 'FRAME' &&
    size - 1 >= 2 &&
    leaf &&
    !tinyGraphic &&
    n.width <= 800 &&
    n.height <= 600
  ) {
    const g = groups.get(sig) || { sig, shape, size, nodes: [] };
    g.nodes.push(n);
    groups.set(sig, g);
  }
  return { size, leaf, sig, shape };
}
for (const id of DATA.frameIds) {
  const f = await figma.getNodeByIdAsync(id);
  if (!f) continue;
  screens++;
  walk(f, 0);
}

// ---- keep the biggest repeated structures first; a piece inside a kept one is not a component of its own
const ancestors = (n) => {
  const out = [];
  for (let p = n.parent; p; p = p.parent) out.push(p);
  return out;
};
const inKept = new Set();
const kept = [];
for (const g of [...groups.values()].sort((a, b) => b.size - a.size || b.nodes.length - a.nodes.length)) {
  const members = g.nodes.filter((m) => !ancestors(m).some((a) => inKept.has(a.id)));
  if (members.length < DATA.minRepeats) continue;
  for (const m of members) inKept.add(m.id);
  kept.push({ ...g, nodes: members });
}
kept.sort((a, b) => b.nodes.length * b.size - a.nodes.length * a.size);
const chosen = kept.slice(0, DATA.maxComponents);

// ---- the Components page
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
let section = page.children.find((c) => c.getSharedPluginData(TAG, 'components') === DATA.runId);
if (!section) {
  section = figma.createSection();
  section.name = 'Patterns';
  section.setSharedPluginData(TAG, 'components', DATA.runId);
  section.fills = solid({ r: 0.965, g: 0.966, b: 0.972 });
  page.appendChild(section);
}
section.name = 'Patterns';
const have = new Map();
for (const c of section.findAll((x) => x.type === 'COMPONENT')) {
  const s = c.getSharedPluginData(TAG, 'sig');
  if (s) have.set(s, c);
}
const screenCount = (g) =>
  new Set(g.nodes.map((m) => ancestors(m).find((a) => a.parent && a.parent.type !== 'FRAME') || m)).size;
async function styleLabel(g) {
  const p = (g.nodes[0].fills || []).find((x) => x.type === 'SOLID' && x.visible !== false);
  if (!p) return 'None';
  const id = p.boundVariables && p.boundVariables.color && p.boundVariables.color.id;
  const v = id ? await figma.variables.getVariableByIdAsync(id) : null;
  return v ? v.name.split('/').pop() : hex(p.color);
}
async function build(g, name) {
  const old = have.get(g.sig);
  if (old) {
    old.description = `Used ${g.nodes.length} times on ${screenCount(g)} screens`;
    if (old.parent && old.parent.type !== 'COMPONENT_SET') old.name = name;
    return old;
  }
  const copy = g.nodes[0].clone();
  for (const h of copy.findAll((x) => !!x.getSharedPluginData(TAG, 'hotspot'))) h.remove();
  section.appendChild(copy);
  const comp = figma.createComponentFromNode(copy);
  comp.name = name;
  comp.description = `Used ${g.nodes.length} times on ${screenCount(g)} screens`;
  comp.setSharedPluginData(TAG, 'sig', g.sig);
  have.set(g.sig, comp);
  return comp;
}

// Captured layers are mostly called "Container": name those by what they look like instead.
const GENERIC = /^(container|frame|group|rectangle|div|section|content|wrapper|component)\b/i;
function kindOf(n) {
  const hasText = n.findOne((x) => x.type === 'TEXT') !== null;
  const painted = (ps) => Array.isArray(ps) && ps.some((p) => p.visible !== false);
  const surface = painted(n.fills) || painted(n.strokes);
  const r = typeof n.cornerRadius === 'number' ? n.cornerRadius : 0;
  if (!hasText) return 'Graphic';
  if (n.height <= 64 && r >= Math.min(n.height / 2, 16)) return 'Pill';
  if (n.height <= 64) return 'Row';
  if (surface && r > 0 && n.height >= 80) return 'Card';
  return 'Block';
}
const base = (g) => {
  const n = g.nodes[0];
  const name = n.name.replace(/\s*\d+$/, '').slice(0, 30);
  return !name || GENERIC.test(name) ? `${kindOf(n)} ${Math.round(n.width)}×${Math.round(n.height)}` : name;
};
const byShape = new Map();
for (const g of chosen) {
  const k = g.shape + '|' + base(g);
  byShape.set(k, [...(byShape.get(k) || []), g]);
}
const names = [];
let sets = 0;
let components = 0;
let occurrences = 0;
const items = [];
const usedNames = new Set();
const uniq = (n) => {
  let out = n;
  for (let i = 2; usedNames.has(out); i++) out = `${n} ${i}`;
  usedNames.add(out);
  return out;
};
for (const list of byShape.values()) {
  if (list.length >= 2) {
    const labels = new Set();
    const comps = [];
    for (const g of list) {
      let label = await styleLabel(g);
      for (let i = 2; labels.has(label); i++) label = `${label} ${i}`;
      labels.add(label);
      comps.push(await build(g, `Style=${label}`));
      occurrences += g.nodes.length;
    }
    const existing = comps.find((c) => c.parent && c.parent.type === 'COMPONENT_SET');
    let set = existing ? existing.parent : null;
    if (!set) {
      set = figma.combineAsVariants(comps, section);
      set.name = uniq(base(list[0]));
    }
    sets++;
    components += comps.length;
    items.push({ node: set, src: list[0].nodes[0], label: `${set.name} · ${list.length} variants` });
    names.push(set.name.slice(0, 60));
  } else {
    const g = list[0];
    const comp = await build(g, uniq(base(g)));
    occurrences += g.nodes.length;
    components++;
    items.push({ node: comp, src: g.nodes[0], label: `${comp.name} · ${g.nodes.length}×` });
    names.push(comp.name.slice(0, 60));
  }
}

// ---- lay the page out as a grid with captions; each component sits on the background it had on the site,
// so white text on a dark footer stays readable. The stage is not part of the component.
function stageColor(src) {
  for (let p = src; p; p = p.parent) {
    const f =
      'fills' in p && Array.isArray(p.fills)
        ? p.fills.find(
            (x) =>
              x.type === 'SOLID' && x.visible !== false && (x.opacity === undefined ? 1 : x.opacity) >= 0.95,
          )
        : null;
    if (f) return f.color;
  }
  return { r: 1, g: 1, b: 1 };
}
for (const old of section.children.filter((c) => c.getSharedPluginData(TAG, 'caption'))) old.remove();
const PAD = 120;
const GAP = 72;
const heading = figma.createText();
heading.fontName = BOLD;
heading.characters = `Patterns · repeated layouts that are not one of the kit's controls`;
heading.fontSize = 24;
heading.fills = solid(INK);
heading.setSharedPluginData(TAG, 'caption', DATA.runId);
section.appendChild(heading);
heading.x = PAD;
heading.y = 40;
const WIDTH = 1800;
const INSET = 16;
let x = PAD;
let y = PAD;
let rowH = 0;
for (const it of items) {
  const n = it.node;
  const w = Math.max(n.width + INSET * 2, 216);
  if (x > PAD && x + w > WIDTH) {
    x = PAD;
    y += rowH + GAP;
    rowH = 0;
  }
  const stage = figma.createRectangle();
  stage.name = 'Stage';
  stage.cornerRadius = 12;
  stage.resize(w, n.height + INSET * 2);
  stage.fills = solid(stageColor(it.src));
  stage.strokes = solid({ r: 0.89, g: 0.9, b: 0.92 });
  stage.setSharedPluginData(TAG, 'caption', DATA.runId);
  section.insertChild(0, stage);
  stage.x = x;
  stage.y = y + 28;
  n.x = x + INSET;
  n.y = y + 28 + INSET;
  const cap = figma.createText();
  cap.fontName = BOLD;
  cap.characters = it.label;
  cap.fontSize = 14;
  cap.fills = solid(INK);
  cap.setSharedPluginData(TAG, 'caption', DATA.runId);
  section.appendChild(cap);
  cap.x = x;
  cap.y = y;
  x += w + GAP;
  rowH = Math.max(rowH, n.height + INSET * 2 + 28);
}
if (!items.length) {
  const note = figma.createText();
  note.fontName = REG;
  note.characters = `No UI repeats ${DATA.minRepeats} or more times across the ${screens} captured screens.`;
  note.fontSize = 16;
  note.fills = solid(MUTED);
  note.setSharedPluginData(TAG, 'caption', DATA.runId);
  section.appendChild(note);
  note.x = PAD;
  note.y = PAD;
}
const right = Math.max(WIDTH, ...section.children.map((c) => c.x + c.width + PAD));
const bottom = Math.max(400, ...section.children.map((c) => c.y + c.height + PAD));
section.resizeWithoutConstraints(right, bottom);
// Stack every lmcap section of the page: kit categories, then icons, then these patterns.
const CATEGORIES = ['Navigation', 'Buttons', 'Links', 'Forms', 'Tabs', 'Badges', 'Cards', 'Footer'];
const tagged = page.children
  .filter((c) => c.type === 'SECTION')
  .map((c) => {
    const k = c.getSharedPluginData(TAG, 'kitSection');
    const rank = k
      ? CATEGORIES.indexOf(k)
      : c.getSharedPluginData(TAG, 'icons')
        ? 20
        : c.getSharedPluginData(TAG, 'components')
          ? 30
          : c.getSharedPluginData(TAG, 'foundations')
            ? -1
            : -99;
    return { c, rank };
  })
  .filter((e) => e.rank > -99)
  .sort((a, b) => a.rank - b.rank);
let yy = 0;
for (const e of tagged) {
  e.c.x = 0;
  e.c.y = yy;
  yy += e.c.height + 200;
}
return { sectionId: section.id, components, sets, occurrences, names: names.slice(0, 40) };
