// lmcap template install. Builds the "for claude" page from the layer trees saved in templates/figma/for-claude/tree.
// Every piece is tagged (shared plugin data lmcap/tpl = the id the piece has in the template files), so cover and kit find
// their pieces by tag in any file. Install sends one tree (or a few) per call and adds it to the page; a tree the page
// already has is skipped, so running it again changes nothing. A copy whose data does not match `sum` changes nothing.
const DATA = __DATA__;
const TAG = 'lmcap';
const KEY = 'tpl';
const rgb = (h) => ({
  r: parseInt(h.slice(1, 3), 16) / 255,
  g: parseInt(h.slice(3, 5), 16) / 255,
  b: parseInt(h.slice(5, 7), 16) / 255,
});
const stats = { nodes: 0, tagged: 0, texts: 0 };
function tag(id, node) {
  node.setSharedPluginData(TAG, KEY, id);
  stats.tagged++;
}

// ---- a damaged copy (one character lost on the way) builds nothing
if (DATA.mode === 'install') {
  const text = JSON.stringify(DATA.trees);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  if (h !== DATA.sum) return { state: 'corrupt', got: h, want: DATA.sum };
}
// ---- what the file has now
const tagged = figma.root.children.find((p) => p.getSharedPluginData(TAG, 'tplpage'));
const hasTree = (pg, id) => !!pg.findOne((x) => x.getSharedPluginData(TAG, KEY) === id);
if (tagged && DATA.mode !== 'install') {
  await tagged.loadAsync();
  const n = tagged.findAll((x) => x.getSharedPluginData(TAG, KEY)).length;
  const has = Object.keys(DATA.roots || {}).filter((k) => hasTree(tagged, DATA.roots[k]));
  return {
    state: 'present',
    pageId: tagged.id,
    pieces: n,
    has,
    version: tagged.getSharedPluginData(TAG, 'tplpage'),
  };
}
if (DATA.mode === 'tag') {
  // The page is the user's own (the file the template came from): tag its pieces by the ids the template files use.
  const page = figma.root.children.find((p) => p.name === DATA.pageName);
  if (!page) return { state: 'missing' };
  await page.loadAsync();
  let n = 0;
  const walk = async (t) => {
    if (t.id) {
      const node = await figma.getNodeByIdAsync(t.id);
      if (node && node.name === t.n) {
        tag(t.id, node);
        n++;
      }
    }
    // stat frames and phones are made from shared pieces: their ids come from the cover file's lists
    const extra = [...(t.ids || [])];
    if (t.use === 'statsRow') for (let i = 0; i < 9; i++) extra.push(`10725:${t.idBase + i}`);
    for (const id of extra) {
      const node = await figma.getNodeByIdAsync(id);
      if (node) {
        tag(id, node);
        n++;
      }
    }
    for (const k of t.kids || []) await walk(k);
  };
  for (const key of Object.keys(DATA.trees)) await walk(DATA.trees[key]);
  page.setSharedPluginData(TAG, 'tplpage', DATA.version);
  return { state: 'tagged', pageId: page.id, version: DATA.version, pieces: n };
}
if (DATA.mode === 'check') {
  const named = figma.root.children.find((p) => p.name === DATA.pageName);
  return { state: named ? 'untagged' : 'missing', ...(named ? { pageId: named.id } : {}) };
}

// ---- builders
function paint(p, bezel) {
  if (p.type === 'SOLID')
    return { type: 'SOLID', color: rgb(p.color), opacity: p.opacity ?? 1, visible: p.visible !== false };
  if (p.type === 'IMAGE') {
    if (p.asset && bezel) return { type: 'IMAGE', imageHash: bezel, scaleMode: p.scaleMode };
    return { type: 'SOLID', color: rgb('#d9dce1') }; // a slot: a run puts its own picture here
  }
  return {
    type: p.type,
    gradientStops: p.stops.map((s) => ({ position: s.pos, color: { ...rgb(s.color), a: s.a } })),
    gradientTransform: p.transform,
    opacity: p.opacity ?? 1,
  };
}
function effect(e) {
  if (e.type === 'LAYER_BLUR')
    return { type: 'LAYER_BLUR', blurType: 'NORMAL', radius: e.radius, visible: e.visible };
  return {
    type: 'DROP_SHADOW',
    color: { ...rgb(e.color), a: e.a },
    offset: { x: e.x, y: e.y },
    radius: e.radius,
    spread: e.spread ?? 0,
    visible: e.visible,
    blendMode: 'NORMAL',
  };
}
const bezelHash = null; // the phone frame is drawn; no picture is sent
const NAMED = { shared: DATA.shared || {} };

function look(n, node) {
  const t = n.t;
  if (n.fills && t !== 'TEXT') node.fills = n.fills.map((p) => paint(p, bezelHash));
  else if (t !== 'TEXT' && 'fills' in node && !n.fills) node.fills = [];
  if (n.strokes && 'strokes' in node) {
    node.strokes = n.strokes.map((p) => paint(p, bezelHash));
    if (n.sw !== undefined) node.strokeWeight = n.sw;
    if (n.sa && t !== 'LINE' && t !== 'VECTOR') node.strokeAlign = n.sa;
    if (n.dash) node.dashPattern = n.dash;
    if (n.sides) {
      // a border on some sides only: top, right, bottom, left
      [node.strokeTopWeight, node.strokeRightWeight, node.strokeBottomWeight, node.strokeLeftWeight] =
        n.sides;
    }
  }
  if (typeof n.cr === 'number' && 'cornerRadius' in node) node.cornerRadius = n.cr;
  if (Array.isArray(n.cr)) {
    node.topLeftRadius = n.cr[0];
    node.topRightRadius = n.cr[1];
    node.bottomRightRadius = n.cr[2];
    node.bottomLeftRadius = n.cr[3];
  }
  if (n.fx && 'effects' in node) node.effects = n.fx.map(effect);
  if (n.op !== undefined) node.opacity = n.op;
  if (n.blend) node.blendMode = n.blend;
  if (n.hidden) node.visible = false;
  if (n.clip !== undefined && 'clipsContent' in node) node.clipsContent = n.clip;
}
function autoLayout(n, node) {
  if (!n.al) return;
  node.layoutMode = n.al.mode;
  node.itemSpacing = n.al.gap ?? 0;
  const pad = n.al.pad || [0, 0, 0, 0];
  [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft] = pad;
  if (n.al.pa) node.primaryAxisAlignItems = n.al.pa;
  if (n.al.ca) node.counterAxisAlignItems = n.al.ca;
}
function sizing(n, node) {
  if (n.al && n.al.pri) {
    node.primaryAxisSizingMode = n.al.pri;
    node.counterAxisSizingMode = n.al.cnt;
  }
}

async function text(n, parent) {
  const node = figma.createText();
  parent.appendChild(node);
  const s = n.text.segs[0];
  await figma.loadFontAsync(s.font);
  node.fontName = s.font;
  node.characters = n.text.chars;
  node.fontSize = s.size;
  node.fills = s.fills.map((p) => paint(p));
  node.lineHeight = s.lh.unit === 'AUTO' ? { unit: 'AUTO' } : { unit: s.lh.unit, value: s.lh.value };
  node.letterSpacing = { unit: s.ls.unit, value: s.ls.value };
  node.textAlignHorizontal = n.text.ah;
  node.textAlignVertical = n.text.av;
  node.textAutoResize = 'NONE';
  node.resize(n.w, Math.max(1, n.h));
  node.textAutoResize = n.text.auto;
  stats.texts++;
  return node;
}

// One node (and its children) from a tree entry, appended to `parent`.
async function make(n, parent, ctx) {
  stats.nodes++;
  if (n.use) {
    // a shared piece (glare, phone, stats row) placed here
    const base = NAMED.shared[n.use];
    if (n.use === 'statsRow') return stats_(n, parent, base);
    const copy = { ...base, id: n.id, x: n.x, y: n.y };
    return make(copy, parent, ctx);
  }
  const t = n.t;
  let node;
  if (t === 'SECTION') node = figma.createSection();
  else if (t === 'FRAME') node = figma.createFrame();
  else if (t === 'RECTANGLE') node = figma.createRectangle();
  else if (t === 'ELLIPSE') node = figma.createEllipse();
  else if (t === 'LINE') node = figma.createLine();
  else if (t === 'VECTOR') node = figma.createVector();
  else if (t === 'TEXT') node = await text(n, parent);
  else if (t === 'GROUP') return group(n, parent, ctx);
  else throw new Error(`LMC-TPL-003 unknown template node type ${t}`);
  if (t !== 'TEXT') parent.appendChild(node);
  node.name = n.n;
  if (t === 'VECTOR' && n.paths) node.vectorPaths = n.paths.map((p) => ({ windingRule: p.wr, data: p.d }));
  else if (t === 'LINE') node.resize(Math.max(n.w, 1), 0);
  else if (t === 'SECTION') node.resizeWithoutConstraints(n.w, n.h);
  else if (t !== 'TEXT') node.resize(Math.max(n.w, 0.01), Math.max(n.h, 0.01));
  if (t === 'ELLIPSE' && n.arc) node.arcData = n.arc;
  if (t !== 'SECTION') look(n, node);
  else if (n.fills) node.fills = n.fills.map((p) => paint(p));
  autoLayout(n, node);
  sizing(n, node);
  place(n, node, parent);
  if (n.id) tag(n.id, node);
  for (const k of n.kids || []) await make(k, node, ctx);
  if (n.devices) await devices(n, node);
  return node;
}
function place(n, node, parent) {
  const auto = parent.layoutMode && parent.layoutMode !== 'NONE';
  if (auto) {
    if (n.ls) {
      node.layoutSizingHorizontal = n.ls[0];
      node.layoutSizingVertical = n.ls[1];
    }
    return;
  }
  if (n.rot) node.rotation = n.rot;
  node.x = n.x ?? 0;
  node.y = n.y ?? 0;
  if (n.cons && 'constraints' in node) {
    try {
      node.constraints = { horizontal: n.cons[0], vertical: n.cons[1] };
    } catch (e) {}
  }
}
async function group(n, parent, ctx) {
  const made = [];
  for (const k of n.kids || []) made.push(await make(k, parent, ctx));
  const g = figma.group(made, parent);
  g.name = n.n;
  g.x = n.x;
  g.y = n.y;
  if (n.id) tag(n.id, g);
  return g;
}
// Phones: the same shared device, one per id in `devices` (ids come from the cover file's list).
async function devices(n, node) {
  const ids = n.ids || [];
  let y = 0;
  for (let i = 0; i < n.devices.length; i++) {
    const d = { ...NAMED.shared.device, id: ids[i], x: 0, y: n.devices[i] };
    await make(d, node, {});
  }
}
// A stats row: three label/value pairs with the ids the cover file lists (frame, label, value in order).
async function stats_(n, parent, base) {
  for (let i = 0; i < base.items.length; i++) {
    const it = base.items[i];
    const idBase = n.idBase + i * 3;
    const f = await make(
      {
        t: 'FRAME',
        n: it.n,
        id: `10725:${idBase}`,
        x: it.x,
        y: n.y,
        w: it.w,
        h: base.h,
        clip: false,
        al: { mode: 'VERTICAL', pri: 'AUTO', cnt: 'FIXED', gap: 8, pad: [0, 0, 0, 0], pa: 'MIN', ca: 'MIN' },
        cons: ['MIN', 'MIN'],
      },
      parent,
      {},
    );
    const mk = (id, chars, size, style, color) => ({
      t: 'TEXT',
      n: chars,
      id,
      x: 0,
      y: 0,
      w: it.w,
      h: size + 4,
      ls: ['FILL', 'HUG'],
      text: {
        chars,
        ah: 'LEFT',
        av: 'TOP',
        auto: 'HEIGHT',
        segs: [
          {
            s: 0,
            e: chars.length,
            font: { family: 'Inter', style },
            size,
            fills: [{ type: 'SOLID', color }],
            lh: { unit: 'AUTO' },
            ls: { unit: 'PERCENT', value: 0 },
          },
        ],
      },
    });
    await make(mk(`10725:${idBase + 1}`, it.label, 18, 'Regular', '#6b6e78'), f, {});
    await make(mk(`10725:${idBase + 2}`, it.value, 34, 'Semi Bold', '#121214'), f, {});
  }
}

// ---- the page: the tagged one, else a new one; each tree goes below what is already there
let page = tagged;
if (page) await page.loadAsync();
else {
  page = figma.createPage();
  page.name = DATA.pageName;
  page.setSharedPluginData(TAG, 'tplpage', DATA.version);
}
await figma.setCurrentPageAsync(page);
const built = [];
const skipped = [];
for (const key of Object.keys(DATA.trees)) {
  const tree = DATA.trees[key];
  if (tree.id && hasTree(page, tree.id)) {
    skipped.push(key);
    continue;
  }
  NAMED.shared = tree.shared || {};
  await make(tree, page, {});
  built.push(key);
}
return { state: 'installed', pageId: page.id, version: DATA.version, built, skipped, ...stats };
