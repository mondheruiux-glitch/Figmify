// lmcap organize · icons: every distinct vector icon found in the captured screens becomes a component in an
// "02 · Icons" section. Components are copies of the captured layers (the SVG paths are kept); nothing is redrawn.
// Names come from the page's own aria-label / title when it gave one. Never deletes a component.
// Each one keeps the places it was seen at, so the kit and the swap know which icon belongs where.
const DATA = __DATA__;
// @include stack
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
const hot = (n) => !!n.getSharedPluginData(TAG, 'hotspot');
const SHAPES = ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'LINE', 'ELLIPSE', 'RECTANGLE'];
const DRAWN = ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'LINE'];
const CONTAINERS = ['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT'];

const hasImage = (n) => ['fills'].some((k) => Array.isArray(n[k]) && n[k].some((p) => p.type === 'IMAGE'));
// An icon: small, no text, no pictures, only vector shapes, at least one of them drawn as a path.
function iconInfo(n) {
  if (!CONTAINERS.includes(n.type) && !DRAWN.includes(n.type)) return null;
  if (n.width < 8 || n.height < 8 || n.width > 240 || n.height > 96) return null;
  if (n.width > 96 && n.height > 64) return null;
  const leaves = [];
  let count = 0;
  let ok = true;
  const walk = (x) => {
    count++;
    if (count > 60 || x.type === 'TEXT' || hasImage(x)) {
      ok = false;
      return;
    }
    if (!('children' in x) || !x.children.length || DRAWN.includes(x.type)) {
      if (!SHAPES.includes(x.type)) ok = false;
      else leaves.push(x);
      return;
    }
    for (const c of x.children) {
      if (hot(c)) continue;
      walk(c);
      if (!ok) return;
    }
  };
  walk(n);
  if (!ok || !leaves.length || leaves.length > 40 || !leaves.some((l) => DRAWN.includes(l.type))) return null;
  return { leaves };
}
const round = (v) => Math.round(v * 10) / 10;
function sigOf(n, info) {
  const o = n.absoluteBoundingBox;
  const parts = info.leaves.map((l) => {
    const a = l.absoluteBoundingBox;
    const geo = l.vectorPaths && l.vectorPaths.length ? l.vectorPaths.map((p) => p.data).join('') : '';
    return [
      l.type,
      round(l.width),
      round(l.height),
      a && o ? round(a.x - o.x) + ',' + round(a.y - o.y) : '',
      geo,
    ].join(':');
  });
  return `${Math.round(n.width)}x${Math.round(n.height)}|${parts.join(';')}`;
}

// ---- find the icons: outermost match wins, nothing inside an icon is looked at again
const groups = new Map();
let screens = 0;
const placed = []; // instances of an icon component, from an earlier run
const painted = (n) =>
  ['fills', 'strokes'].some((k) => Array.isArray(n[k]) && n[k].some((p) => p.visible !== false));
/** A button with only an icon in it is drawn by vectors too: its paint and the room around the icon are not the icon. */
function wraps(n) {
  if (!n.children || !n.children.length) return false;
  if (painted(n)) return true;
  const [c] = n.children;
  return (
    n.children.length === 1 &&
    CONTAINERS.includes(c.type) &&
    n.width - c.width >= 8 &&
    n.height - c.height >= 8
  );
}
async function scan(n, frame) {
  for (const c of n.children || []) {
    if (hot(c) || c.getSharedPluginData(TAG, 'spec')) continue;
    const main = c.type === 'INSTANCE' ? await c.getMainComponentAsync() : null;
    if (main && (main.getSharedPluginData(TAG, 'iconSig') || main.getSharedPluginData(TAG, 'spare'))) {
      placed.push({ comp: main, node: c, frame });
      continue;
    }
    const info = iconInfo(c);
    if (info && !wraps(c)) {
      const sig = sigOf(c, info);
      const g = groups.get(sig) || { sig, nodes: [], frames: new Set() };
      g.nodes.push({ node: c, frame });
      g.frames.add(frame.id);
      groups.set(sig, g);
    } else await scan(c, frame);
  }
}
for (const id of DATA.frameIds) {
  const f = await figma.getNodeByIdAsync(id);
  if (!f) continue;
  screens++;
  await scan(f, f);
}
const chosen = [...groups.values()].sort((a, b) => b.nodes.length - a.nodes.length).slice(0, DATA.maxIcons);

// ---- names from the page where its box matches
const rel = (e) => {
  const a = e.node.absoluteBoundingBox;
  const f = e.frame.absoluteBoundingBox;
  return a && f ? { x: a.x - f.x, y: a.y - f.y, w: a.width, h: a.height } : null;
};
function pageName(g) {
  for (const e of g.nodes) {
    const r = rel(e);
    if (!r) continue;
    for (const n of DATA.names)
      if (
        n.name &&
        n.frameId === e.frame.id &&
        Math.max(
          Math.abs(n.box.x - r.x),
          Math.abs(n.box.y - r.y),
          Math.abs(n.box.w - r.w),
          Math.abs(n.box.h - r.h),
        ) <= 3
      )
        return n.name;
  }
  return '';
}

// ---- the Icons section
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
let section = page.children.find((c) => c.getSharedPluginData(TAG, 'icons'));
if (!section) {
  section = figma.createSection();
  section.setSharedPluginData(TAG, 'icons', DATA.runId);
  section.fills = solid({ r: 0.965, g: 0.966, b: 0.972 });
  page.appendChild(section);
}
section.name = '02 · Icons';
const have = new Map();
for (const c of section.findAll((x) => x.type === 'COMPONENT')) {
  const s = c.getSharedPluginData(TAG, 'iconSig');
  if (s) have.set(s, c);
}
for (const old of section.children.filter((c) => c.getSharedPluginData(TAG, 'caption'))) old.remove();
const DEFAULT_NAME = /^Icon \/ Icon \d+x\d+( \d+)?$/;
const used = new Set([...have.values()].filter((c) => !DEFAULT_NAME.test(c.name)).map((c) => c.name));
const uniq = (n) => {
  let out = n;
  for (let i = 2; used.has(out); i++) out = `${n} ${i}`;
  used.add(out);
  return out;
};
let named = 0;
let created = 0;
const MAX_PLACES = 1500;
const places = new Map();
const note = (comp, e) => {
  const r = rel(e);
  if (!r) return;
  if (!places.has(comp)) places.set(comp, JSON.parse(comp.getSharedPluginData(TAG, 'iconAt') || '[]'));
  const list = places.get(comp);
  const at = [e.frame.id, round(r.x), round(r.y), round(r.w), round(r.h)];
  if (list.length < MAX_PLACES && !list.some((p) => p.join() === at.join())) list.push(at);
};
for (const g of chosen) {
  const first = g.nodes[0].node;
  const nm = pageName(g);
  const label = nm ? `Icon / ${nm}` : `Icon / Icon ${Math.round(first.width)}x${Math.round(first.height)}`;
  let comp = have.get(g.sig);
  if (comp) {
    if (DEFAULT_NAME.test(comp.name) && nm) comp.name = uniq(label);
  } else {
    const copy = first.clone();
    for (const h of copy.findAll ? copy.findAll((x) => hot(x)) : []) h.remove();
    section.appendChild(copy);
    comp = figma.createComponentFromNode(copy);
    comp.name = uniq(label);
    comp.setSharedPluginData(TAG, 'iconSig', g.sig);
    // The drawing grows and shrinks with the icon.
    for (const c of comp.findAll((x) => 'constraints' in x))
      c.constraints = { horizontal: 'SCALE', vertical: 'SCALE' };
    have.set(g.sig, comp);
    created++;
  }
  if (nm) named++;
  for (const e of g.nodes) note(comp, e);
}
for (const e of placed) if (e.comp.getSharedPluginData(TAG, 'iconSig')) note(e.comp, e);
const items = [...have.values()].map((comp) => {
  const list = places.get(comp) || JSON.parse(comp.getSharedPluginData(TAG, 'iconAt') || '[]');
  comp.setSharedPluginData(TAG, 'iconAt', JSON.stringify(list));
  comp.description = `Used ${list.length} times on ${new Set(list.map((p) => p[0])).size} screens`;
  return { comp, uses: list.length };
});

// ---- grid: icon on a light tile (a dark one for white icons), name under it
// True when every visible paint in the icon is near white, so it would vanish on a white tile.
function isLight(comp) {
  let seen = 0;
  let light = 0;
  for (const n of comp.findAll((x) => SHAPES.includes(x.type)))
    for (const k of ['fills', 'strokes'])
      if (Array.isArray(n[k]))
        for (const p of n[k])
          if (p.type === 'SOLID' && p.visible !== false && (p.opacity === undefined || p.opacity > 0.05)) {
            seen++;
            if (p.color.r > 0.9 && p.color.g > 0.9 && p.color.b > 0.9) light++;
          }
  return seen > 0 && light === seen;
}

const PAD = 120;
const CELL = 140;
const COLS = 10;
let row = 0;
// Icons that are light-coloured sit on the dark surface, the rest on the light one; light surface first.
items.sort((a, b) => Number(isLight(a.comp)) - Number(isLight(b.comp)) || b.uses - a.uses);
const toRgb = (h) => {
  const n = parseInt(h.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
};
const LIGHT = DATA.palette ? toRgb(DATA.palette.light) : { r: 1, g: 1, b: 1 };
const DARK = DATA.palette ? toRgb(DATA.palette.dark) : { r: 0.2, g: 0.21, b: 0.24 };
items.forEach((it, i) => {
  const col = i % COLS;
  row = Math.floor(i / COLS);
  const x = PAD + col * (CELL + 24);
  const y = PAD + 56 + row * (CELL + 64);
  const tile = figma.createRectangle();
  tile.name = 'Tile';
  tile.cornerRadius = 12;
  tile.resize(CELL, CELL);
  tile.fills = solid(isLight(it.comp) ? DARK : LIGHT);
  tile.strokes = solid({ r: 0.89, g: 0.9, b: 0.92 });
  tile.setSharedPluginData(TAG, 'caption', DATA.runId);
  section.insertChild(0, tile);
  tile.x = x;
  tile.y = y;
  const c = it.comp;
  c.x = x + Math.round((CELL - c.width) / 2);
  c.y = y + Math.round((CELL - c.height) / 2);
  const cap = figma.createText();
  cap.fontName = REG;
  cap.characters = `${c.name.replace(/^Icon \/ /, '')} · ${it.uses}×`.slice(0, 40);
  cap.fontSize = 12;
  cap.fills = solid(MUTED);
  cap.resize(CELL, cap.height);
  cap.textAutoResize = 'HEIGHT';
  cap.setSharedPluginData(TAG, 'caption', DATA.runId);
  section.appendChild(cap);
  cap.x = x;
  cap.y = y + CELL + 8;
});
const heading = items.length
  ? `${items.length} found in ${screens} screens`
  : `No icons found in ${screens} screens`;
const title = figma.createText();
title.fontName = BOLD;
title.characters = `02 · Icons  ·  ${heading}`;
title.fontSize = 24;
title.fills = solid(INK);
section.appendChild(title);
title.setSharedPluginData(TAG, 'caption', DATA.runId);
title.x = PAD;
title.y = PAD;
const rows = items.length ? row + 1 : 0;
section.resizeWithoutConstraints(
  PAD * 2 + Math.max(1, Math.min(COLS, items.length)) * (CELL + 24),
  PAD * 2 + 56 + rows * (CELL + 64),
);

stackSections(page);
return {
  sectionId: section.id,
  icons: items.length,
  created,
  named,
  occurrences: items.reduce((n, i) => n + i.uses, 0),
};
