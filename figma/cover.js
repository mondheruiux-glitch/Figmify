// lmcap organize · cover and read me. Rebuilt on every run; only nodes tagged by lmcap are replaced.
const DATA = __DATA__;
const TAG = 'lmcap';
const INK = { r: 0.07, g: 0.07, b: 0.08 },
  MUTED = { r: 0.42, g: 0.43, b: 0.47 },
  PAPER = { r: 0.98, g: 0.98, b: 0.97 },
  LINE = { r: 0.88, g: 0.89, b: 0.91 },
  LINK = { r: 0.15, g: 0.3, b: 0.75 };
const solid = (c) => [{ type: 'SOLID', color: c }];
const REG = { family: 'Inter', style: 'Regular' };
let BOLD = { family: 'Inter', style: 'Semi Bold' };
await figma.loadFontAsync(REG);
try {
  await figma.loadFontAsync(BOLD);
} catch (e) {
  BOLD = REG;
}

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}
const fillX = (n) => {
  try {
    n.layoutSizingHorizontal = 'FILL';
  } catch (e) {}
};

function text(chars, size, font, color, width) {
  const t = figma.createText();
  t.fontName = font;
  t.characters = chars;
  t.fontSize = size;
  t.fills = solid(color);
  if (width) {
    t.resize(width, t.height);
    t.textAutoResize = 'HEIGHT';
  }
  return t;
}
function rect(name, x, y, w, h, fill, radius) {
  const r = figma.createRectangle();
  r.name = name;
  r.resize(w, h);
  r.x = x;
  r.y = y;
  if (radius) r.cornerRadius = radius;
  r.fills = fill ? solid(fill) : [];
  return r;
}
async function fresh(pageId, key) {
  const page = await figma.getNodeByIdAsync(pageId);
  await page.loadAsync();
  if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
  for (const old of page.children.filter((c) => c.getSharedPluginData(TAG, key) === DATA.runId)) old.remove();
  return page;
}
// A picture of a captured screen: its top part, cropped to w × h. Figma images are at most 4096 px per side.
async function shotFill(shot, w, h, pixels) {
  if (!DATA.exportable || !shot || !shot.nodeId) return null;
  try {
    const node = await figma.getNodeByIdAsync(shot.nodeId);
    if (!node) return null;
    const width = Math.max(100, Math.min(pixels, Math.floor((4000 * node.width) / node.height)));
    const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'WIDTH', value: width } });
    const k = Math.min(1, (h / w) * (node.width / node.height));
    return [
      {
        type: 'IMAGE',
        imageHash: figma.createImage(bytes).hash,
        scaleMode: 'CROP',
        imageTransform: [
          [1, 0, 0],
          [0, k, 0],
        ],
      },
    ];
  } catch (e) {
    return null;
  }
}
// ---------------------------------------------------------------- Cover: copies of the two templates.
// The templates (website and mobile) live on the "for claude" page. A run copies them and changes only their text,
// the logo and the photos. Without the templates a plain cover is drawn. A slot is found in the copy by its path from the template frame.
const coverPage = await fresh(DATA.coverPageId, 'cover');
const c = DATA.cover;
const pathOf = (root, node) => {
  const p = [];
  for (let n = node; n !== root; n = n.parent) {
    if (!n || !n.parent) return null;
    p.unshift(n.parent.children.indexOf(n));
  }
  return p;
};
const follow = (root, p) => p.reduce((n, i) => (n && n.children ? n.children[i] : null), root);
// A template that is not in the file (the "for claude" page was removed) gives null: the run draws a plain cover.
// Template pieces. Found by tag on the "for claude" page lmcap installed (lmcap/tpl = the id the template files use).
// In the file the template came from (no tags yet) a piece is found by that id, but only if it sits on the "for claude" page.
let __tpl;
async function tplNode(id) {
  if (!__tpl) {
    const page = figma.root.children.find((p) => p.getSharedPluginData('lmcap', 'tplpage'));
    __tpl = { page, map: new Map() };
    if (page) {
      await page.loadAsync();
      for (const n of page.findAll((x) => x.getSharedPluginData('lmcap', 'tpl')))
        __tpl.map.set(n.getSharedPluginData('lmcap', 'tpl'), n);
    }
  }
  if (__tpl.page) return __tpl.map.get(id) || null;
  const n = await figma.getNodeByIdAsync(id);
  if (n && n.getSharedPluginData('lmcap', 'tpl') === id) return n;
  let p = n;
  while (p && p.type !== 'PAGE') p = p.parent;
  return p && p.name === 'for claude' ? n : null;
}
async function copyOf(key) {
  const t = DATA.tpl[key];
  const orig = t && (await tplNode(t.frame));
  if (!orig) return null;
  if (orig.type !== 'FRAME') throw new Error(`LMC-TPL-001 missing piece: cover-${key}`);
  const clone = orig.clone();
  coverPage.appendChild(clone);
  clone.name = key === 'web' ? 'Cover' : 'Cover · mobile';
  clone.setSharedPluginData(TAG, 'cover', DATA.runId);
  const slot = async (id, what) => {
    const o = await tplNode(id);
    const p = o && pathOf(orig, o);
    const n = p && follow(clone, p);
    if (!n) throw new Error(`LMC-TPL-002 cover-${key} has no ${what}`);
    return n;
  };
  return { t, clone, slot };
}
async function setText(node, chars) {
  const f = node.fontName === figma.mixed ? node.getRangeFontName(0, 1) : node.fontName;
  await figma.loadFontAsync(f);
  node.characters = chars;
}
// The captured logo (a copy of its layer) replaces the `Logo here` text, at its place and height; no logo: the name.
async function setLogo(slotText) {
  const logo = DATA.logo;
  const frame = logo && (await figma.getNodeByIdAsync(logo.frameId));
  if (frame) {
    const fb = frame.absoluteBoundingBox;
    const hit = frame.findAll((n) => {
      const b = n.absoluteBoundingBox;
      return (
        b &&
        Math.abs(b.x - fb.x - logo.box.x) < 3 &&
        Math.abs(b.y - fb.y - logo.box.y) < 3 &&
        Math.abs(b.width - logo.box.w) < 3 &&
        Math.abs(b.height - logo.box.h) < 3
      );
    })[0];
    if (hit) {
      const g = hit.clone();
      const parent = slotText.parent;
      parent.insertChild(parent.children.indexOf(slotText), g);
      const k = Math.min(slotText.height / g.height, slotText.width / g.width);
      if (k !== 1) g.rescale(k);
      g.name = 'Logo';
      g.x = slotText.x;
      g.y = slotText.y;
      slotText.remove();
      return 'captured';
    }
  }
  await setText(slotText, c.site);
  return 'text';
}
const meta = `${c.site} / ${c.date} · ${c.status}`;
const values = c.stats.slice(0, 3).map((s) => s[1]);
async function fill(copy) {
  const { t, slot } = copy;
  await setText(await slot(t.name, 'project name'), c.name || c.site);
  await setText(await slot(t.meta, 'host and date text'), meta);
  for (let i = 0; i < 3; i++) await setText(await slot(t.stats[i][1], 'stat value'), values[i] ?? '');
  return await setLogo(await slot(t.logo, 'Logo here'));
}
// No website template: a plain 1920 × 1080 cover with the same text, stats and the home screen's picture.
async function plainCover() {
  const f = figma.createFrame();
  coverPage.appendChild(f);
  f.name = 'Cover';
  f.setSharedPluginData(TAG, 'cover', DATA.runId);
  f.resize(1920, 1080);
  f.fills = solid(PAPER);
  f.clipsContent = true;
  const accent = c.accent ? rgb(c.accent) : INK;
  f.appendChild(rect('Accent', 120, 120, 96, 8, accent, 4));
  const name = text(c.name || c.site, 90, BOLD, INK, 760);
  f.appendChild(name);
  name.x = 120;
  name.y = 168;
  const sub = text(meta, 28, REG, MUTED, 760);
  f.appendChild(sub);
  sub.x = 120;
  sub.y = name.y + name.height + 24;
  c.stats.slice(0, 3).forEach(([label, value], i) => {
    const v = text(String(value), 64, BOLD, INK, 220);
    const l = text(label, 22, REG, MUTED, 220);
    f.appendChild(v);
    f.appendChild(l);
    v.x = l.x = 120 + i * 250;
    v.y = 780;
    l.y = v.y + v.height + 4;
  });
  const shot = rect('Screen', 960, 120, 840, 840, LINE, 16);
  f.appendChild(shot);
  const hero = await shotFill(c.hero, shot.width, shot.height, 1600);
  if (hero) shot.fills = hero;
  return { frame: f, photo: hero ? 1 : 0 };
}

let photos = 0;
let logoKind = 'text';
let cover;
const web = await copyOf('web');
if (web) {
  logoKind = await fill(web);
  const laptop = await web.slot(web.t.photo, 'laptop screen');
  const heroFill = await shotFill(c.hero, laptop.width, laptop.height, 1600);
  if (heroFill) {
    laptop.fills = heroFill;
    photos++;
  }
  cover = web.clone;
} else {
  const plain = await plainCover();
  cover = plain.frame;
  photos += plain.photo;
}
const mob = await copyOf('mobile');
if (mob) {
  await fill(mob);
  for (let i = 0; i < mob.t.devices.length && DATA.phones.length; i++) {
    const dev = await mob.slot(mob.t.devices[i], 'phone');
    const screen = dev.findOne((n) => n.name === 'Screenshot');
    if (!screen) throw new Error('LMC-TPL-002 cover-mobile has no Screenshot in a phone');
    const f = await shotFill(DATA.phones[i % DATA.phones.length], screen.width, screen.height, 700);
    if (f) {
      screen.fills = f;
      photos++;
    }
  }
  mob.clone.x = cover.x + cover.width + 200;
  mob.clone.y = 0;
}
cover.x = 0;
cover.y = 0;
let thumbnail = false;
let thumbnailError = '';
if (DATA.thumbnail) {
  try {
    // The node must be on the page that is open.
    await figma.setCurrentPageAsync(coverPage);
    await figma.setFileThumbnailNodeAsync(cover);
    thumbnail = true;
  } catch (e) {
    thumbnailError = String((e && e.message) || e).slice(0, 160);
  }
}

// ---------------------------------------------------------------- Read me: one hugging column.
const readmePage = await fresh(DATA.readmePageId, 'readme');
const doc = figma.createFrame();
doc.name = 'Read me';
doc.setSharedPluginData(TAG, 'readme', DATA.runId);
readmePage.appendChild(doc);
doc.layoutMode = 'VERTICAL';
doc.resize(1200, 100); // resize first: it resets the sizing modes
doc.counterAxisSizingMode = 'FIXED';
doc.primaryAxisSizingMode = 'AUTO';
doc.itemSpacing = 40;
doc.paddingTop = doc.paddingBottom = 96;
doc.paddingLeft = doc.paddingRight = 96;
doc.cornerRadius = 24;
doc.fills = solid({ r: 1, g: 1, b: 1 });
doc.x = 0;
doc.y = 0;

function stack(name, gap) {
  const f = figma.createFrame();
  f.name = name;
  f.layoutMode = 'VERTICAL';
  f.resize(100, 10);
  f.counterAxisSizingMode = 'FIXED';
  f.primaryAxisSizingMode = 'AUTO';
  f.itemSpacing = gap;
  f.fills = [];
  return f;
}
function para(chars, size, font, color) {
  const t = text(chars, size, font, color, 100);
  t.lineHeight = { unit: 'PERCENT', value: 150 };
  return t;
}
const head = stack('Title', 8);
doc.appendChild(head);
fillX(head);
const title = para('Read me', 56, BOLD, INK);
head.appendChild(title);
fillX(title);
const subtitle = para(`${c.site} · ${c.date}`, 18, REG, MUTED);
head.appendChild(subtitle);
fillX(subtitle);

for (const block of DATA.readme) {
  const rule = rect('Divider', 0, 0, 100, 1, LINE);
  doc.appendChild(rule);
  fillX(rule);
  const b = stack(block.heading, 12);
  doc.appendChild(b);
  fillX(b);
  const h = para(block.heading, 24, BOLD, INK);
  b.appendChild(h);
  fillX(h);
  for (const line of block.lines) {
    const t = para(line.text, 16, REG, line.link ? LINK : INK);
    b.appendChild(t);
    fillX(t);
    if (line.link) {
      t.setRangeHyperlink(0, t.characters.length, line.link);
      t.setRangeTextDecoration(0, t.characters.length, 'UNDERLINE');
    }
  }
}
return {
  coverId: cover.id,
  mobileCoverId: mob ? mob.clone.id : null,
  template: !!web,
  readmeId: doc.id,
  thumbnail,
  thumbnailError,
  logo: logoKind,
  photos,
};
