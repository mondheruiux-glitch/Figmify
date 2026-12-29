// lmcap organize · flows: one Section per flow, steps left to right, one row per size, thumbnails link to the screens.
const DATA = __DATA__;
const TAG = 'lmcap';
const INK = { r: 0.07, g: 0.07, b: 0.08 },
  MUTED = { r: 0.42, g: 0.43, b: 0.47 },
  LINE = { r: 0.8, g: 0.81, b: 0.84 };
const WARN = { r: 0.75, g: 0.35, b: 0.05 };
const solid = (c) => [{ type: 'SOLID', color: c }];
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
for (const old of page.children.filter((c) => c.getSharedPluginData(TAG, 'flow'))) old.remove();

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
const thumbs = new Map();
let thumbnails = 0;
// The visible top of a screen at high resolution. Exporting a whole 10,000 px page would be squeezed under Figma's
// 4096 px limit and come out blurry, so a clipped copy of just the top is exported instead.
async function topImage(nodeId, w, h) {
  const key = `${nodeId}:${w}x${h}`;
  if (thumbs.has(key)) return thumbs.get(key);
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node) return null;
  const cropH = Math.min(node.height, Math.round((node.width * h) / w));
  const copy = node.clone();
  let hash = null;
  try {
    copy.clipsContent = true;
    copy.resizeWithoutConstraints(node.width, cropH);
    const px = Math.min(
      4000,
      Math.round(w * (DATA.thumbScale || 4)),
      Math.floor((4000 * node.width) / cropH),
    );
    const bytes = await copy.exportAsync({ format: 'PNG', constraint: { type: 'WIDTH', value: px } });
    hash = figma.createImage(bytes).hash;
  } finally {
    copy.remove();
  }
  thumbs.set(key, hash);
  thumbnails++;
  return hash;
}
async function thumb(step, w, h) {
  const r = figma.createRectangle();
  r.resize(w, h);
  r.cornerRadius = 8;
  r.strokes = solid(LINE);
  r.fills = solid({ r: 0.95, g: 0.95, b: 0.96 });
  if (!DATA.thumbnails || !step.nodeId) return r;
  try {
    const hash = await topImage(step.nodeId, w, h);
    if (hash) r.fills = [{ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL' }];
  } catch (e) {}
  return r;
}
async function arrow() {
  const v = figma.createVector();
  v.name = 'arrow';
  v.strokes = solid(MUTED);
  v.strokeWeight = 1.5;
  await v.setVectorNetworkAsync({
    vertices: [
      { x: 0, y: 0 },
      { x: 40, y: 0, strokeCap: 'ARROW_LINES' },
    ],
    segments: [{ start: 0, end: 1 }],
    regions: [],
  });
  return v;
}

const sections = {};
let cards = 0;
let y = 0;
if (!DATA.flows.length) {
  // Never leave the page blank: say why and how to add flows.
  const note = figma.createSection();
  note.name = 'Flows';
  note.setSharedPluginData(TAG, 'flow', `${DATA.runId}:none`);
  note.fills = solid({ r: 0.965, g: 0.966, b: 0.972 });
  page.appendChild(note);
  const head = label('No flows yet', 32, BOLD, INK, 720);
  note.appendChild(head);
  head.x = DATA.pad;
  head.y = DATA.pad;
  const body = label(
    'A flow is a short journey through linked screens, such as Home → Pricing → Sign up. lmcap builds flows from the roles of the pages it captured and the links between them. This capture has too few linked pages to build one. Capture more pages, or write flows yourself: run lmcap blueprint --raw, add them to "flows" and apply with lmcap blueprint --set, then organize again.',
    16,
    REG,
    MUTED,
    720,
  );
  body.lineHeight = { unit: 'PERCENT', value: 150 };
  note.appendChild(body);
  body.x = DATA.pad;
  body.y = head.y + head.height + 16;
  note.x = 0;
  note.y = 0;
  note.resizeWithoutConstraints(720 + DATA.pad * 2, body.y + body.height + DATA.pad);
  y = note.height + DATA.gap;
}
for (const flow of DATA.flows) {
  const section = figma.createSection();
  section.name = flow.name;
  section.setSharedPluginData(TAG, 'flow', `${DATA.runId}:${flow.id}`);
  section.fills = solid({ r: 0.965, g: 0.966, b: 0.972 });
  page.appendChild(section);
  let rowY = DATA.pad;
  let maxX = 0;
  for (const row of flow.rows) {
    const rowLabel = label(row.label, 13, BOLD, INK, 400);
    section.appendChild(rowLabel);
    rowLabel.x = DATA.pad;
    rowLabel.y = rowY;
    rowY += rowLabel.height + 16;
    const w = row.mobile ? Math.round(DATA.thumbWidth / 2) : DATA.thumbWidth;
    const h = row.mobile ? Math.round(w * 1.9) : Math.round((w * DATA.thumbHeight) / DATA.thumbWidth); // phone-shaped previews
    let x = DATA.pad;
    let rowH = 0;
    for (let i = 0; i < row.steps.length; i++) {
      const step = row.steps[i];
      const card = figma.createFrame();
      card.name = step.label;
      card.layoutMode = 'VERTICAL';
      card.itemSpacing = 8;
      card.primaryAxisSizingMode = 'AUTO';
      card.counterAxisSizingMode = 'AUTO';
      card.fills = [];
      card.appendChild(await thumb(step, w, h));
      const cap = label(step.label, 11, REG, MUTED, w);
      card.appendChild(cap);
      const title = label(step.title, 14, BOLD, INK, w);
      if (step.nodeId)
        title.setRangeHyperlink(0, title.characters.length, { type: 'NODE', value: step.nodeId });
      card.appendChild(title);
      if (step.via === 'no direct link')
        card.appendChild(label('No direct link from the previous step', 11, REG, WARN, w));
      section.appendChild(card);
      card.x = x;
      card.y = rowY;
      cards++;
      rowH = Math.max(rowH, card.height || w);
      x += w;
      if (i < row.steps.length - 1) {
        const a = await arrow();
        section.appendChild(a);
        const gap = step.action ? 144 : 64;
        a.x = x + Math.round((gap - 40) / 2);
        a.y = rowY + Math.round(h / 2);
        // What the visitor does to get to the next screen, under the arrow.
        if (step.action) {
          const act = label(step.action, 11, BOLD, INK, gap - 24);
          act.textAlignHorizontal = 'CENTER';
          section.appendChild(act);
          act.name = 'action';
          act.x = x + 12;
          act.y = a.y + 10;
        }
        x += gap;
      }
    }
    maxX = Math.max(maxX, x);
    rowY += rowH + 48;
  }
  section.x = 0;
  section.y = y;
  section.resizeWithoutConstraints(maxX + DATA.pad, rowY + DATA.pad - 48);
  y += section.height + DATA.gap;
  sections[flow.id] = section.id;
}
if (DATA.others.length) {
  // The pages no flow passes through, with how to get to each: no captured page is missing here.
  const section = figma.createSection();
  section.name = 'Other screens';
  section.setSharedPluginData(TAG, 'flow', `${DATA.runId}:others`);
  section.fills = solid({ r: 0.965, g: 0.966, b: 0.972 });
  page.appendChild(section);
  const PER_ROW = 6;
  const w = DATA.thumbWidth;
  const across = PER_ROW * (w + 32) - 32;
  const put = (n, x, top) => {
    section.appendChild(n);
    n.x = x;
    n.y = top;
    return n;
  };
  const linkTo = (t, o, end) => t.setRangeHyperlink(0, end, { type: 'NODE', value: o.nodeId });
  const head = put(label('Other screens', 32, BOLD, INK, across), DATA.pad, DATA.pad);
  let top = head.y + head.height + 8;
  const sub = put(
    label('Pages no flow above passes through, and how a visitor gets to each.', 16, REG, MUTED, across),
    DATA.pad,
    top,
  );
  top += sub.height + 32;
  const shown = DATA.others.slice(0, DATA.otherCards);
  for (let i = 0; i < shown.length; i += PER_ROW) {
    let rowH = 0;
    for (const [k, o] of shown.slice(i, i + PER_ROW).entries()) {
      const card = figma.createFrame();
      card.name = o.label;
      card.layoutMode = 'VERTICAL';
      card.itemSpacing = 8;
      card.primaryAxisSizingMode = 'AUTO';
      card.counterAxisSizingMode = 'AUTO';
      card.fills = [];
      card.appendChild(await thumb(o, w, DATA.thumbHeight));
      card.appendChild(label(o.label, 11, REG, MUTED, w));
      const title = label(o.title, 14, BOLD, INK, w);
      linkTo(title, o, title.characters.length);
      card.appendChild(title);
      card.appendChild(label(o.how, 11, REG, MUTED, w));
      put(card, DATA.pad + k * (w + 32), top);
      cards++;
      rowH = Math.max(rowH, card.height || w);
    }
    top += rowH + 32;
  }
  for (const o of DATA.others.slice(shown.length)) {
    const line = put(label(`${o.label}  ${o.title}  ·  ${o.how}`, 14, REG, INK, across), DATA.pad, top);
    linkTo(line, o, `${o.label}  ${o.title}`.length);
    top += line.height + 12;
  }
  section.x = 0;
  section.y = y;
  section.resizeWithoutConstraints(across + DATA.pad * 2, top + DATA.pad - 32);
  sections.others = section.id;
}
return { sections, cards, thumbnails };
