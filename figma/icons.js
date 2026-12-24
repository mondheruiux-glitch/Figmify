// lmcap organize · icons: every distinct vector icon found in the captured screens becomes a component in an
// "Icons" section. Components are copies of the captured layers (the SVG paths are kept); nothing is redrawn.
// Names come from the page's own aria-label / title when it gave one. Never deletes a component.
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
const hot = (n) => !!n.getSharedPluginData(TAG, 'hotspot');
const SHAPES = ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'LINE', 'ELLIPSE', 'RECTANGLE'];
const DRAWN = ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'LINE'];
const CONTAINERS = ['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT'];
const CATEGORIES = ['Navigation', 'Buttons', 'Links', 'Forms', 'Tabs', 'Badges', 'Cards', 'Footer'];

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
const frames = [];
function scan(n, frame) {
  for (const c of n.children || []) {
    if (hot(c) || c.getSharedPluginData(TAG, 'spec')) continue;
    const info = iconInfo(c);
    if (info) {
      const sig = sigOf(c, info);
      const g = groups.get(sig) || { sig, nodes: [], frames: new Set() };
      g.nodes.push({ node: c, frame });
      g.frames.add(frame.id);
      groups.set(sig, g);
    } else scan(c, frame);
  }
}
for (const id of DATA.frameIds) {
  const f = await figma.getNodeByIdAsync(id);
  if (!f) continue;
  screens++;
  frames.push(f);
  scan(f, f);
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
  section.name = 'Icons';
  section.setSharedPluginData(TAG, 'icons', DATA.runId);
  section.fills = solid({ r: 0.965, g: 0.966, b: 0.972 });
  page.appendChild(section);
}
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
const items = [];
let named = 0;
let created = 0;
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
    have.set(g.sig, comp);
    created++;
  }
  if (nm) named++;
  comp.description = `Used ${g.nodes.length} times on ${g.frames.size} screens`;
  items.push({ comp, uses: g.nodes.length });
}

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
items.sort((a, b) => Number(isLight(a.comp)) - Number(isLight(b.comp)));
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
let title = null;
const headerPiece = DATA.pieces ? await figma.getNodeByIdAsync(DATA.pieces['category header']) : null;
if (headerPiece) {
  title = headerPiece.clone();
  section.appendChild(title);
  const set = async (layer, chars) => {
    const t = title.findOne((x) => x.type === 'TEXT' && x.name === layer);
    if (!t) return;
    await figma.loadFontAsync(t.fontName === figma.mixed ? t.getRangeFontName(0, 1) : t.fontName);
    t.characters = chars;
  };
  await set('Title', 'Icons');
  await set('Count', `${items.length} icons`);
  await set('Description', `Atoms · ${heading}`);
} else {
  title = figma.createText();
  title.fontName = BOLD;
  title.characters = `Icons · ${heading}`;
  title.fontSize = 24;
  title.fills = solid(INK);
  section.appendChild(title);
}
title.setSharedPluginData(TAG, 'caption', DATA.runId);
title.x = PAD;
title.y = PAD;
const rows = items.length ? row + 1 : 0;
section.resizeWithoutConstraints(
  PAD * 2 + Math.max(1, Math.min(COLS, items.length)) * (CELL + 24),
  PAD * 2 + 56 + rows * (CELL + 64),
);

// ---- stack every lmcap section of the page: kit categories, then icons, then the other patterns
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
return {
  sectionId: section.id,
  icons: items.length,
  created,
  named,
  occurrences: chosen.reduce((n, g) => n + g.nodes.length, 0),
};
