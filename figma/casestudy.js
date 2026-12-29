// lmcap organize · case study: one page drawn from boxes, texts and pictures. `src/figma/data/case-study.ts` decides what
// is on it; this script only draws. A page that was edited by hand is kept beside the new one.
const DATA = __DATA__;
const TAG = 'lmcap';
const KEY = 'casestudy';
const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
};
const solid = (hex) => [{ type: 'SOLID', color: rgb(hex) }];

// The site's own families. A style Figma does not have falls back to the next one, and in the end to Inter.
async function load(family, styles) {
  for (const style of styles)
    try {
      await figma.loadFontAsync({ family, style });
      return { family, style };
    } catch (e) {}
  return null;
}
const HEAVY = ['Bold', 'Semi Bold', 'SemiBold', 'Medium', 'Regular'];
const LIGHT = ['Regular', 'Book', 'Medium'];
const fonts = {};
for (const use of ['head', 'text']) {
  const own = DATA.fonts[use];
  for (const bold of [true, false])
    fonts[`${use}:${bold}`] =
      (own && (await load(own.family, bold ? HEAVY : LIGHT))) ||
      (await load('Inter', bold ? ['Semi Bold', 'Regular'] : ['Regular']));
}

// ---------------------------------------------------------------- pictures
let pictures = 0;
const images = new Map();
/** The visible top of a screen: a clipped copy is exported, because a whole long page would come out blurry. */
async function topImage(id, w, h) {
  const key = `${id}:${w}x${h}`;
  if (images.has(key)) return images.get(key);
  const node = DATA.exportable ? await figma.getNodeByIdAsync(id) : null;
  if (!node) return null;
  const cropH = Math.min(node.height, Math.round((node.width * h) / w));
  const copy = node.clone();
  let hash = null;
  try {
    copy.clipsContent = true;
    copy.resizeWithoutConstraints(node.width, cropH);
    const px = Math.min(4000, Math.round(w * 3), Math.floor((4000 * node.width) / cropH));
    const bytes = await copy.exportAsync({ format: 'PNG', constraint: { type: 'WIDTH', value: px } });
    hash = figma.createImage(bytes).hash;
    pictures++;
  } catch (e) {
  } finally {
    copy.remove();
  }
  images.set(key, hash);
  return hash;
}

// ---------------------------------------------------------------- drawing
const places = new Map();
const later = [];
const rows = [];
function sizeOf(n, w) {
  if (w === 'fill') n.layoutSizingHorizontal = 'FILL';
}
async function draw(d, parent) {
  if (d.k === 'text') {
    const st = DATA.styles[d.st];
    const t = figma.createText();
    t.fontName = fonts[`${st.font}:${st.bold}`];
    t.characters = d.s;
    t.fontSize = st.size;
    t.lineHeight = { unit: 'PERCENT', value: st.lh };
    t.fills = solid(d.c);
    if (d.center) t.textAlignHorizontal = 'CENTER';
    parent.appendChild(t);
    if (d.w === 'hug') t.textAutoResize = 'WIDTH_AND_HEIGHT';
    else {
      t.resize(typeof d.w === 'number' ? d.w : 100, t.height);
      t.textAutoResize = 'HEIGHT';
      sizeOf(t, d.w);
    }
    if (d.to) later.push([t, d.to, d.plain]);
    return t;
  }
  if (d.k === 'shot') {
    const r = figma.createRectangle();
    r.name = d.name;
    r.resize(d.w, d.h);
    r.cornerRadius = d.radius;
    const hash = await topImage(d.node, d.w, d.h);
    r.fills = hash
      ? [{ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL' }]
      : [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.91 } }];
    parent.appendChild(r);
    return r;
  }
  const f = figma.createFrame();
  f.name = d.name;
  f.layoutMode = d.dir === 'V' ? 'VERTICAL' : 'HORIZONTAL';
  if (d.dir === 'W') {
    f.layoutWrap = 'WRAP';
    f.counterAxisSpacing = d.gap || 0;
  }
  // resize first: it sets both sizing modes to fixed
  f.resize(typeof d.w === 'number' ? d.w : 100, d.h || 100);
  const across = d.dir === 'V' ? 'counterAxisSizingMode' : 'primaryAxisSizingMode';
  const down = d.dir === 'V' ? 'primaryAxisSizingMode' : 'counterAxisSizingMode';
  f[across] = d.w === 'hug' ? 'AUTO' : 'FIXED';
  f[down] = d.h ? 'FIXED' : 'AUTO';
  f.itemSpacing = d.gap || 0;
  const [top, right, bottom, left] = d.pad || [0, 0, 0, 0];
  f.paddingTop = top;
  f.paddingRight = right;
  f.paddingBottom = bottom;
  f.paddingLeft = left;
  if (d.center) f.counterAxisAlignItems = 'CENTER';
  if (d.middle) f.primaryAxisAlignItems = 'CENTER';
  f.fills = d.fill ? solid(d.fill) : [];
  if (d.stroke) {
    f.strokes = solid(d.stroke);
    f.strokeWeight = 1;
    if (d.dash) f.dashPattern = [6, 6];
  }
  if (d.radius) {
    f.cornerRadius = d.radius;
    f.clipsContent = true;
  } else f.clipsContent = false;
  parent.appendChild(f);
  sizeOf(f, d.w);
  if (d.id) places.set(d.id, f);
  for (const kid of d.kids) await draw(kid, f);
  // Inner rows come first, so a card already has its final height here.
  if (d.even && f.children.length > 1) rows.push(f);
  return f;
}

/** What the page holds, to tell later whether somebody changed it by hand. */
const printOf = (root) => {
  let h = 5381;
  const walk = (n) => {
    const paint = Array.isArray(n.fills) ? n.fills.map((p) => p.type + (p.imageHash || '')).join() : '';
    const s = `${n.type}|${n.type === 'TEXT' ? n.characters : ''}|${paint}|${(n.children || []).length}`;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return String(h);
};

const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);

const root = figma.createFrame();
root.name = 'Case study';
root.layoutMode = 'VERTICAL';
root.resize(DATA.width, 100);
root.counterAxisSizingMode = 'FIXED';
root.primaryAxisSizingMode = 'AUTO';
root.fills = solid(DATA.bg);
page.appendChild(root);
for (const s of DATA.sections) await draw(s, root);
// Only now everything has its final width. A smallest height still lets a card grow with its words.
for (const r of rows) {
  const tallest = Math.max(...r.children.map((n) => n.height));
  for (const n of r.children)
    if (n.type === 'FRAME' && n.layoutMode !== 'NONE' && n.fills.length) n.minHeight = tallest;
}
for (const [t, to, plain] of later) {
  const place = to.at ? places.get(to.at) : null;
  const link = to.url
    ? { type: 'URL', value: to.url }
    : { type: 'NODE', value: to.node || (place && place.id) };
  if (!link.value) continue;
  t.setRangeHyperlink(0, t.characters.length, link);
  t.setRangeTextDecoration(0, t.characters.length, plain ? 'NONE' : 'UNDERLINE');
}

// The earlier page: removed when nobody touched it, else kept to the right of the new one.
let kept = 0;
for (const old of page.children.filter((c) => c.getSharedPluginData(TAG, KEY) === DATA.runId)) {
  if (old.getSharedPluginData(TAG, 'print') === printOf(old)) {
    old.remove();
    continue;
  }
  old.setSharedPluginData(TAG, KEY, '');
  old.setSharedPluginData(TAG, 'yours', '1'); // the audit leaves it alone
  old.name = 'Case study · your edits';
  kept = 1;
}
root.x = 0;
root.y = 0;
root.setSharedPluginData(TAG, KEY, DATA.runId);
root.setSharedPluginData(TAG, 'print', printOf(root));
let x = root.width + 200;
for (const other of page.children) {
  if (other === root || other.id === root.id) continue;
  if (!other.getSharedPluginData(TAG, 'yours')) continue;
  other.x = x;
  other.y = 0;
  x += other.width + 200;
}

const first = places.get('d1');
let top = first ? first.y : 0;
for (let n = first && first.parent; n && n !== root && n.id !== root.id; n = n.parent) top += n.y;
const last = root.children[root.children.length - 1];
return {
  frameId: root.id,
  sections: DATA.sections.length,
  pictures,
  firstDecision: first ? Math.round((100 * top) / Math.max(1, last.y + last.height)) : null,
  kept,
};
