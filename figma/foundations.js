// lmcap organize · foundations: Section "01 · Foundations" of the Components page. Swatches, text, spacing, radius and
// effect samples that use the variables and styles the tokens step made, and instances of the icon components.
// Draws nothing new: every sample is bound to something that already exists, and says which one.
const DATA = __DATA__;
const TAG = 'lmcap';
const INK = { r: 0.07, g: 0.07, b: 0.08 };
const MUTED = { r: 0.42, g: 0.43, b: 0.47 };
const LINE = { r: 0.89, g: 0.9, b: 0.92 };
const solid = (c) => [{ type: 'SOLID', color: c }];
const REG = { family: 'Inter', style: 'Regular' };
let BOLD = { family: 'Inter', style: 'Semi Bold' };
await figma.loadFontAsync(REG);
try {
  await figma.loadFontAsync(BOLD);
} catch (e) {
  BOLD = REG;
}
const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
};

const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
for (const old of page.children.filter((c) => c.getSharedPluginData(TAG, 'foundations'))) old.remove();
const section = figma.createSection();
section.name = '01 · Foundations';
section.setSharedPluginData(TAG, 'foundations', DATA.runId);
section.fills = solid({ r: 0.965, g: 0.966, b: 0.972 });
page.appendChild(section);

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
function stack(name, dir, gap, width) {
  const f = figma.createFrame();
  f.name = name;
  f.layoutMode = dir;
  f.resize(width || 100, 10); // resize first: it resets the sizing modes
  f.primaryAxisSizingMode = dir === 'VERTICAL' ? 'AUTO' : 'FIXED';
  f.counterAxisSizingMode = dir === 'VERTICAL' ? 'FIXED' : 'AUTO';
  f.itemSpacing = gap;
  f.fills = [];
  return f;
}
const sheet = stack('Foundations', 'VERTICAL', 48, 1200);
sheet.paddingTop = sheet.paddingBottom = sheet.paddingLeft = sheet.paddingRight = 96;
sheet.fills = solid({ r: 1, g: 1, b: 1 });
sheet.cornerRadius = 24;
section.appendChild(sheet);
sheet.x = 120;
sheet.y = 120;
function group(title, count) {
  const g = stack(title, 'VERTICAL', 20, 100);
  sheet.appendChild(g);
  fillX(g);
  const h = text(`${title}  ·  ${count}`, 24, BOLD, INK, 100);
  g.appendChild(h);
  fillX(h);
  return g;
}
function wrap(g) {
  const w = stack('Items', 'HORIZONTAL', 24, 100);
  w.layoutWrap = 'WRAP';
  w.counterAxisSpacing = 24;
  g.appendChild(w);
  fillX(w);
  return w;
}
const head = stack('Title', 'VERTICAL', 8, 100);
sheet.appendChild(head);
fillX(head);
const h1 = text('01 · Foundations', 40, BOLD, INK, 100);
head.appendChild(h1);
fillX(h1);

const report = { swatches: 0, textSamples: 0, scales: 0, effects: 0, icons: 0, bound: 0 };
const T = DATA.tokens;
if (!T) {
  const note = text(
    'Run with design tokens on to see colours, type, spacing, radii and shadows here, linked to the variables and styles.',
    16,
    REG,
    MUTED,
    100,
  );
  head.appendChild(note);
  fillX(note);
} else {
  const sub = text(
    'Every sample below uses a variable or style of this file. The label names it.',
    16,
    REG,
    MUTED,
    100,
  );
  head.appendChild(sub);
  fillX(sub);
  const variable = async (id) => (id ? await figma.variables.getVariableByIdAsync(id) : null);

  if (T.colors.length) {
    const w = wrap(group('Colours', T.colors.length));
    for (const c of T.colors) {
      const card = stack(c.name, 'VERTICAL', 6, 120);
      const sw = figma.createRectangle();
      sw.name = c.hex;
      sw.resize(120, 64);
      sw.cornerRadius = 10;
      sw.strokes = solid(LINE);
      const base = { type: 'SOLID', color: rgb(c.hex) };
      const v = await variable(c.id);
      sw.fills = [v ? figma.variables.setBoundVariableForPaint(base, 'color', v) : base];
      if (v) report.bound++;
      card.appendChild(sw);
      card.appendChild(text(c.name, 12, BOLD, INK, 120));
      card.appendChild(text(c.hex, 11, REG, MUTED, 120));
      w.appendChild(card);
      report.swatches++;
    }
  }
  if (T.text.length) {
    const g = group('Text styles', T.text.length);
    for (const t of T.text) {
      const row = stack(t.name, 'HORIZONTAL', 24, 100);
      g.appendChild(row);
      fillX(row);
      row.counterAxisAlignItems = 'CENTER';
      row.appendChild(text(t.name, 12, BOLD, INK, 200));
      const sample = figma.createText();
      if (t.id) {
        sample.fontName = { family: t.family, style: t.style };
        sample.characters = 'The quick brown fox';
        try {
          await sample.setTextStyleIdAsync(t.id);
          report.bound++;
        } catch (e) {}
      } else {
        sample.fontName = REG;
        sample.characters = `${t.family} is not installed in Figma`;
        sample.fontSize = 14;
      }
      sample.fills = solid(INK);
      row.appendChild(sample);
      report.textSamples++;
    }
  }
  for (const [title, list, kind] of [
    ['Spacing', T.space, 'space'],
    ['Radius', T.radius, 'radius'],
  ]) {
    if (!list.length) continue;
    const w = wrap(group(title, list.length));
    for (const s of list) {
      const card = stack(s.name, 'VERTICAL', 6, 120);
      const tile = figma.createRectangle();
      tile.name = 'tile';
      const v = await variable(s.id);
      if (kind === 'space') {
        tile.resize(Math.max(1, Math.min(s.v, 120)), 16);
        tile.fills = solid({ r: 0.15, g: 0.3, b: 0.75 });
        if (v)
          try {
            tile.setBoundVariable('width', v);
            report.bound++;
          } catch (e) {}
      } else {
        tile.resize(100, 56);
        tile.cornerRadius = Math.min(s.v, 28);
        tile.fills = solid({ r: 0.93, g: 0.95, b: 1 });
        tile.strokes = solid({ r: 0.15, g: 0.3, b: 0.75 });
        if (v)
          for (const k of ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'])
            try {
              tile.setBoundVariable(k, v);
            } catch (e) {}
        if (v) report.bound++;
      }
      card.appendChild(tile);
      card.appendChild(text(s.name, 12, BOLD, INK, 120));
      card.appendChild(text(s.v >= 999 ? 'full' : `${s.v}px`, 11, REG, MUTED, 120));
      w.appendChild(card);
      report.scales++;
    }
  }
  if (T.shadows.length) {
    const w = wrap(group('Effects', T.shadows.length));
    for (const s of T.shadows) {
      const card = stack(s.name, 'VERTICAL', 10, 140);
      const tile = figma.createRectangle();
      tile.name = 'tile';
      tile.resize(140, 72);
      tile.cornerRadius = 12;
      tile.fills = solid({ r: 1, g: 1, b: 1 });
      if (s.id)
        try {
          await tile.setEffectStyleIdAsync(s.id);
          report.bound++;
        } catch (e) {}
      card.appendChild(tile);
      card.appendChild(text(`${s.name} · ${s.blur}px blur`, 11, REG, MUTED, 140));
      w.appendChild(card);
      report.effects++;
    }
  }
}

// Icons: instances of the icon components the icons step made (same Components page).
const iconSection = page.children.find((c) => c.getSharedPluginData(TAG, 'icons'));
const iconComps = iconSection
  ? iconSection.findAll((n) => n.type === 'COMPONENT').slice(0, DATA.maxIcons)
  : [];
if (iconComps.length) {
  const w = wrap(group('Icons', iconComps.length));
  for (const comp of iconComps) {
    const card = stack(comp.name, 'VERTICAL', 6, 72);
    const inst = comp.createInstance();
    card.appendChild(inst);
    card.appendChild(text(comp.name, 11, REG, MUTED, 72));
    w.appendChild(card);
    report.icons++;
  }
}
section.resizeWithoutConstraints(sheet.width + 240, sheet.height + 240);

// Stack every lmcap section of the page: Foundations first, then kit categories, icons, patterns.
const CATEGORIES = ['Navigation', 'Buttons', 'Links', 'Forms', 'Tabs', 'Badges', 'Cards', 'Footer'];
const ranked = page.children
  .filter((c) => c.type === 'SECTION')
  .map((c) => {
    const k = c.getSharedPluginData(TAG, 'kitSection');
    const rank = c.getSharedPluginData(TAG, 'foundations')
      ? -1
      : k
        ? /^\d\d · /.test(k)
          ? Number(k.slice(0, 2)) - 2
          : CATEGORIES.indexOf(k)
        : c.getSharedPluginData(TAG, 'icons')
          ? 20
          : c.getSharedPluginData(TAG, 'components')
            ? 30
            : -99;
    return { c, rank };
  })
  .filter((e) => e.rank > -99)
  .sort((a, b) => a.rank - b.rank);
let yy = 0;
for (const e of ranked) {
  e.c.x = 0;
  e.c.y = yy;
  yy += e.c.height + 200;
}
return { sectionId: section.id, ...report };
