// lmcap organize · area: frame names, spec cards, Dev Mode annotations, prototype hotspots and
// flow starting points for one area. Rebuilds only nodes it tagged itself.
const DATA = __DATA__;
const TAG = 'lmcap';
const INK = { r: 0.07, g: 0.07, b: 0.08 };
const MUTED = { r: 0.42, g: 0.43, b: 0.47 };
const LINE = { r: 0.89, g: 0.9, b: 0.92 };
const solid = (color) => [{ type: 'SOLID', color }];
const W = DATA.specWidth - 48;

const REG = { family: 'Inter', style: 'Regular' };
let BOLD = { family: 'Inter', style: 'Semi Bold' };
await figma.loadFontAsync(REG);
try {
  await figma.loadFontAsync(BOLD);
} catch (e) {
  BOLD = REG;
}

function text(chars, size = 13, font = REG, color = INK, width = W) {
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
function stack(name, dir, gap, width) {
  const f = figma.createFrame();
  f.name = name;
  f.layoutMode = dir;
  if (width) f.resize(width, 10);
  f.primaryAxisSizingMode = 'AUTO';
  f.counterAxisSizingMode = width ? 'FIXED' : 'AUTO';
  f.itemSpacing = gap;
  f.fills = [];
  return f;
}
function linkify(t, link) {
  if (!link || !t.characters.length) return;
  t.setRangeHyperlink(0, t.characters.length, link);
  t.setRangeTextDecoration(0, t.characters.length, 'UNDERLINE');
}
function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

function specCard(r) {
  const card = stack(`Spec · ${r.code}`, 'VERTICAL', 16, DATA.specWidth);
  card.paddingTop = card.paddingBottom = card.paddingLeft = card.paddingRight = 24;
  card.fills = solid({ r: 1, g: 1, b: 1 });
  card.strokes = solid(LINE);
  card.strokeWeight = 1;
  card.cornerRadius = 12;
  card.setSharedPluginData(TAG, 'spec', DATA.runId);
  const head = stack('Header', 'VERTICAL', 4, W);
  head.appendChild(text(r.code, 12, REG, MUTED));
  head.appendChild(text(r.title, 20, BOLD));
  const pill = stack('Status', 'HORIZONTAL', 0, 0);
  pill.paddingLeft = pill.paddingRight = 8;
  pill.paddingTop = pill.paddingBottom = 4;
  pill.cornerRadius = 6;
  pill.fills = solid({ r: 0.93, g: 0.95, b: 1 });
  pill.appendChild(text(r.status, 11, REG, { r: 0.15, g: 0.3, b: 0.75 }, 0));
  head.appendChild(pill);
  card.appendChild(head);
  for (const row of r.rows) {
    const block = stack(row.label, 'VERTICAL', 4, W);
    block.appendChild(text(row.label, row.lead ? 13 : 12, row.lead ? BOLD : REG, row.lead ? INK : MUTED));
    if (row.swatches) {
      const sw = stack('Swatches', 'HORIZONTAL', 6, 0);
      for (const hex of row.swatches) {
        const box = figma.createRectangle();
        box.name = hex;
        box.resize(20, 20);
        box.cornerRadius = 4;
        box.fills = solid(rgb(hex));
        box.strokes = solid(LINE);
        sw.appendChild(box);
      }
      block.appendChild(sw);
      block.appendChild(text(row.swatches.join('  '), 11, REG, MUTED));
    } else {
      for (const line of row.lines) {
        const t = text(line.text, row.lead ? 14 : 13);
        linkify(t, line.link);
        block.appendChild(t);
      }
    }
    card.appendChild(block);
  }
  return card;
}

const report = { named: 0, cards: 0, annotations: 0, hotspots: 0, starts: 0, ready: 0 };
const ourCategories = new Set(Object.values(DATA.categories));
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);

for (const r of DATA.routes) {
  const section = await figma.getNodeByIdAsync(r.sectionId);
  if (!section) continue;
  for (const old of section.children.filter((c) => c.getSharedPluginData(TAG, 'spec'))) old.remove();
  if (DATA.features.specCards) {
    const card = specCard(r);
    section.appendChild(card);
    card.x = DATA.pad;
    card.y = DATA.pad;
    report.cards++;
  }
  for (const f of r.frames) {
    const frame = await figma.getNodeByIdAsync(f.nodeId);
    if (!frame) continue;
    frame.name = f.name;
    report.named++;
    if (DATA.features.annotations) {
      try {
        const keep = (frame.annotations || []).filter(
          (a) =>
            !(a.categoryId && ourCategories.has(a.categoryId)) &&
            !(a.labelMarkdown || '').startsWith('**lmcap**'),
        );
        const ours = f.annotations.map((a) =>
          DATA.categories[a.category]
            ? { labelMarkdown: a.md, categoryId: DATA.categories[a.category] }
            : { labelMarkdown: a.md },
        );
        frame.annotations = [...keep, ...ours];
        report.annotations += ours.length;
      } catch (e) {}
    }
    for (const old of frame.children.filter((c) => c.getSharedPluginData(TAG, 'hotspot'))) old.remove();
    if (DATA.features.hotspots) {
      for (const h of f.hotspots) {
        const spot = figma.createFrame();
        spot.name = `hotspot → ${h.label}`;
        spot.fills = [];
        spot.setSharedPluginData(TAG, 'hotspot', DATA.runId);
        frame.appendChild(spot);
        if (frame.layoutMode && frame.layoutMode !== 'NONE') spot.layoutPositioning = 'ABSOLUTE';
        spot.resize(Math.max(h.w, 1), Math.max(h.h, 1));
        spot.x = h.x;
        spot.y = h.y;
        try {
          await spot.setReactionsAsync([
            {
              trigger: { type: 'ON_CLICK' },
              actions: [
                {
                  type: 'NODE',
                  destinationId: h.to,
                  navigation: 'NAVIGATE',
                  transition: null,
                  preserveScrollPosition: false,
                },
              ],
            },
          ]);
          report.hotspots++;
        } catch (e) {
          spot.remove();
        }
      }
    }
  }
  if (DATA.features.markReady) {
    try {
      section.devStatus = { type: 'READY_FOR_DEV', description: r.status };
      report.ready++;
    } catch (e) {}
  }
  if (section.children.length) {
    const right = Math.max(...section.children.map((c) => c.x + c.width));
    const bottom = Math.max(...section.children.map((c) => c.y + c.height));
    section.resizeWithoutConstraints(right + DATA.pad, bottom + DATA.pad);
  }
}

if (DATA.features.starts) {
  const key = `starts:${DATA.areaKey}`; // per area: in the single layout every area writes to one page
  const ours = new Set(DATA.starts.map((s) => s.nodeId));
  const before = new Set(JSON.parse(page.getSharedPluginData(TAG, key) || '[]'));
  const keep = (page.flowStartingPoints || []).filter((s) => !ours.has(s.nodeId) && !before.has(s.nodeId));
  page.flowStartingPoints = [...keep, ...DATA.starts]; // Figma refuses two for one node; DATA.starts has none
  page.setSharedPluginData(TAG, key, JSON.stringify([...ours]));
  report.starts = DATA.starts.length;
}
return report;
