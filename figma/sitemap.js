// lmcap organize · sitemap: Home on top, one column per area, cards with a preview that link to the screens.
// Rebuilt on every run; only the Section tagged by lmcap is replaced.
const DATA = __DATA__;
const TAG = 'lmcap';
const CARD_W = 260,
  THUMB_H = 150,
  COL_GAP = 72,
  ROW_GAP = 20,
  INDENT = 24,
  PAD = 96,
  HEAD_H = 120;
const INK = { r: 0.07, g: 0.07, b: 0.08 },
  MUTED = { r: 0.42, g: 0.43, b: 0.47 },
  LINE = { r: 0.72, g: 0.74, b: 0.78 },
  EDGE = { r: 0.88, g: 0.89, b: 0.91 },
  CANVAS = { r: 0.965, g: 0.966, b: 0.972 };
const HIDDEN_INK = { r: 0.55, g: 0.3, b: 0.05 };
const ACCENTS = [
  { r: 0.15, g: 0.3, b: 0.75 },
  { r: 0.05, g: 0.55, b: 0.5 },
  { r: 0.85, g: 0.5, b: 0.1 },
  { r: 0.8, g: 0.25, b: 0.4 },
  { r: 0.3, g: 0.6, b: 0.25 },
  { r: 0.4, g: 0.4, b: 0.55 },
];
const solid = (c) => [{ type: 'SOLID', color: c }];
const mix = (a, b, t) => ({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t });
const REG = { family: 'Inter', style: 'Regular' };
let BOLD = { family: 'Inter', style: 'Semi Bold' };
await figma.loadFontAsync(REG);
try {
  await figma.loadFontAsync(BOLD);
} catch (e) {
  BOLD = REG;
}

const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
for (const old of page.children.filter((c) => c.getSharedPluginData(TAG, 'sitemap') === DATA.runId))
  old.remove();

const section = figma.createSection();
section.name = 'Site map';
section.setSharedPluginData(TAG, 'sitemap', DATA.runId);
section.fills = solid(CANVAS);
page.appendChild(section);

const fillX = (n) => {
  try {
    n.layoutSizingHorizontal = 'FILL';
  } catch (e) {}
};
function label(chars, size, font, color, width) {
  const t = figma.createText();
  t.fontName = font;
  t.characters = chars;
  t.fontSize = size;
  t.fills = solid(color);
  t.resize(width, t.height);
  t.textAutoResize = 'HEIGHT';
  return t;
}
function bar(name, x, y, w, h, color) {
  const r = figma.createRectangle();
  r.name = name;
  section.appendChild(r);
  r.resize(Math.max(w, 1), Math.max(h, 1));
  r.x = x;
  r.y = y;
  r.fills = solid(color);
  return r;
}
function frame(name, dir, gap) {
  const f = figma.createFrame();
  f.name = name;
  f.layoutMode = dir;
  f.itemSpacing = gap;
  f.fills = [];
  return f;
}

// Pictures of the screens: the top of each page, exported small. Figma images are at most 4096 px per side.
const hashes = new Map();
let previews = 0;
async function previewFill(c) {
  if (!DATA.previews || !c.link || !c.size) return null;
  try {
    let hash = hashes.get(c.link);
    if (!hash) {
      const node = await figma.getNodeByIdAsync(c.link);
      if (!node) return null;
      const width = Math.max(100, Math.min(CARD_W * 2, Math.floor((4000 * node.width) / node.height)));
      const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'WIDTH', value: width } });
      hash = figma.createImage(bytes).hash;
      hashes.set(c.link, hash);
    }
    const k = Math.min(1, (THUMB_H / CARD_W) * (c.size.w / c.size.h));
    previews++;
    return [
      {
        type: 'IMAGE',
        imageHash: hash,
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

async function card(c, accent) {
  const f = frame(`${c.code} ${c.title}`.slice(0, 60), 'VERTICAL', 0);
  f.resize(CARD_W, 100); // resize first: it resets the sizing modes
  f.counterAxisSizingMode = 'FIXED';
  f.primaryAxisSizingMode = 'AUTO';
  f.cornerRadius = 14;
  f.clipsContent = true;
  f.fills = solid({ r: 1, g: 1, b: 1 });
  f.strokes = solid(c.nav ? accent : EDGE);
  f.strokeWeight = c.nav ? 2 : 1;
  f.effects = [
    {
      type: 'DROP_SHADOW',
      color: { r: 0, g: 0, b: 0, a: 0.06 },
      offset: { x: 0, y: 4 },
      radius: 12,
      spread: 0,
      visible: true,
      blendMode: 'NORMAL',
    },
  ];
  const shot = figma.createRectangle();
  shot.name = 'Preview';
  shot.resize(CARD_W, THUMB_H);
  shot.fills = (await previewFill(c)) || solid(mix({ r: 1, g: 1, b: 1 }, accent, 0.1));
  f.appendChild(shot);
  fillX(shot);
  const body = frame('Details', 'VERTICAL', 4);
  body.resize(CARD_W, 50);
  body.counterAxisSizingMode = 'FIXED';
  body.primaryAxisSizingMode = 'AUTO';
  body.paddingTop = body.paddingBottom = 12;
  body.paddingLeft = body.paddingRight = 14;
  f.appendChild(body);
  fillX(body);
  const meta = label(
    `${c.code} · ${c.role}${c.badge ? '  ' + c.badge : ''}${c.nav ? ' · header nav' : ''}`,
    11,
    REG,
    MUTED,
    CARD_W - 28,
  );
  body.appendChild(meta);
  fillX(meta);
  const title = label(c.title, 15, BOLD, INK, CARD_W - 28);
  if (c.link) title.setRangeHyperlink(0, title.characters.length, { type: 'NODE', value: c.link });
  body.appendChild(title);
  fillX(title);
  const path = label(c.path, 12, REG, MUTED, CARD_W - 28);
  body.appendChild(path);
  fillX(path);
  // A screen nobody links to says how it was found; same-address views are listed under their page.
  if (c.origin) {
    const o = label(c.origin, 11, BOLD, HIDDEN_INK, CARD_W - 28);
    body.appendChild(o);
    fillX(o);
  }
  if (c.views && c.views.length) {
    const v = label(`Views: ${c.views.join(' · ')}`, 11, REG, MUTED, CARD_W - 28);
    body.appendChild(v);
    fillX(v);
  }
  section.appendChild(f);
  return f;
}
function chip(text, accent) {
  const p = frame(`Area ${text}`.slice(0, 50), 'HORIZONTAL', 8);
  p.paddingLeft = 12;
  p.paddingRight = 14;
  p.paddingTop = p.paddingBottom = 7;
  p.cornerRadius = 999;
  p.fills = solid(mix({ r: 1, g: 1, b: 1 }, accent, 0.16));
  p.primaryAxisSizingMode = 'AUTO';
  p.counterAxisSizingMode = 'AUTO';
  p.counterAxisAlignItems = 'CENTER';
  const dot = figma.createEllipse();
  dot.resize(10, 10);
  dot.fills = solid(accent);
  p.appendChild(dot);
  const t = figma.createText();
  t.fontName = BOLD;
  t.characters = text;
  t.fontSize = 14;
  t.fills = solid(mix(INK, accent, 0.4));
  p.appendChild(t);
  section.appendChild(p);
  return p;
}

const colX = (i) => PAD + i * (CARD_W + COL_GAP);
const cols = DATA.columns;
const width = Math.max(1, cols.length) * (CARD_W + COL_GAP) - COL_GAP + PAD * 2;
let cards = 0;

const titleText = label('Site map', 40, BOLD, INK, 600);
section.appendChild(titleText);
titleText.x = PAD;
titleText.y = PAD - 24;
const count = cols.reduce((n, col) => n + col.cards.length, 1);
const legend = label(
  `${count} pages in ${cols.length + 1} areas. Coloured outline: in the header navigation. ×N: N pages share the layout. Dashed line: opened by a click, no link. No line: named only in the site's scripts. Click a title to open its screen.`,
  14,
  REG,
  MUTED,
  Math.max(600, width - PAD * 2),
);
section.appendChild(legend);
legend.x = PAD;
legend.y = titleText.y + titleText.height + 8;

const WARN = { r: 0.75, g: 0.35, b: 0.05 };
const homeAccent = ACCENTS[0];
const home = await card(DATA.home, homeAccent);
home.x = Math.max(PAD, width / 2 - CARD_W / 2);
home.y = PAD + HEAD_H;
cards++;
const busY = home.y + home.height + 48;
let bottom = home.y + home.height;
const drops = [home.x + CARD_W / 2];
for (let i = 0; i < cols.length; i++) {
  const col = cols[i];
  const accent = ACCENTS[(i + 1) % ACCENTS.length];
  const x = colX(i);
  const head = chip(`${col.area} · ${col.cards.length}`, accent);
  head.x = x;
  head.y = busY + 28;
  let y = head.y + head.height + 20;
  const spineX = x - 16;
  const ticks = [];
  for (const c of col.cards) {
    const f = await card(c, accent);
    f.x = x + c.indent * INDENT;
    f.y = y;
    ticks.push({ y: y + f.height / 2, x: f.x, kind: c.connector || 'solid' });
    y += f.height + ROW_GAP;
    cards++;
  }
  if (ticks.length) {
    bar('Spine', spineX, head.y + head.height / 2, 2, ticks.at(-1).y - (head.y + head.height / 2), LINE);
    for (const t of ticks) {
      if (t.kind === 'none') continue; // a page only the site's scripts name: listed, not connected
      if (t.kind === 'dashed') {
        for (let dx = 0; dx < t.x - spineX; dx += 10)
          bar('Branch (click)', spineX + dx, t.y, Math.min(6, t.x - spineX - dx), 2, LINE);
      } else bar('Branch', spineX, t.y, t.x - spineX, 2, LINE);
    }
    bar('Spine start', spineX, head.y + head.height / 2, x - spineX, 2, LINE);
  }
  bar('Drop', x + head.width / 2 - 1, busY, 2, head.y - busY, LINE);
  drops.push(x + head.width / 2);
  bottom = Math.max(bottom, y);
}
// The last column: what was not captured, and why. The Read me holds the full list.
const gaps = DATA.notCaptured;
let width2 = width;
if (gaps && gaps.items.length) {
  const x = PAD + cols.length * (CARD_W + COL_GAP);
  const head = chip(`Not captured · ${gaps.items.length + gaps.more}`, WARN);
  head.x = x;
  head.y = busY + 28;
  let y = head.y + head.height + 20;
  for (const g of gaps.items) {
    const box = frame(`Not captured ${g.label}`.slice(0, 60), 'VERTICAL', 4);
    box.resize(CARD_W, 50);
    box.counterAxisSizingMode = 'FIXED';
    box.primaryAxisSizingMode = 'AUTO';
    box.paddingTop = box.paddingBottom = 10;
    box.paddingLeft = box.paddingRight = 14;
    box.cornerRadius = 12;
    box.fills = solid(mix({ r: 1, g: 1, b: 1 }, WARN, 0.08));
    box.strokes = solid(mix({ r: 1, g: 1, b: 1 }, WARN, 0.4));
    box.dashPattern = [6, 4];
    section.appendChild(box);
    const t1 = label(g.label, 13, BOLD, INK, CARD_W - 28);
    box.appendChild(t1);
    fillX(t1);
    const t2 = label(g.reason, 11, REG, MUTED, CARD_W - 28);
    box.appendChild(t2);
    fillX(t2);
    box.x = x;
    box.y = y;
    y += box.height + ROW_GAP;
  }
  if (gaps.more) {
    const more = label(`+ ${gaps.more} more in the Read me`, 12, REG, MUTED, CARD_W);
    section.appendChild(more);
    more.x = x;
    more.y = y;
    y += more.height;
  }
  bottom = Math.max(bottom, y);
  width2 = x + CARD_W + PAD;
}
if (cols.length) {
  bar('Home drop', home.x + CARD_W / 2 - 1, home.y + home.height, 2, busY - (home.y + home.height), LINE);
  const lo = Math.min(...drops);
  bar('Bus', lo - 1, busY, Math.max(...drops) - lo + 2, 2, LINE);
}
section.x = 0;
section.y = 0;
section.resizeWithoutConstraints(width2, bottom + PAD);
return { sectionId: section.id, cards, previews };
