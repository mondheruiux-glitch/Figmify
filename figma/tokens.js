// lmcap organize · tokens: one variable collection, text and effect styles, and a "Design tokens" sheet.
// Only touches what lmcap made: the collection, variables and styles are found by the IDs stored in the run.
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
const prev = DATA.previous || { variables: {}, textStyles: {}, effectStyles: {} };
const T = DATA.tokens;
const codeName = (t) => DATA.code[t.name] || '--' + t.name.replace(/\//g, '-');

// ---- collection and variables
let collection = DATA.collectionId
  ? await figma.variables.getVariableCollectionByIdAsync(DATA.collectionId)
  : null;
// A new run of the same site finds the collection an earlier run made (same name) instead of adding a second copy.
const COLLECTION_NAME = 'lmcap · ' + DATA.host;
if (!collection)
  collection =
    (await figma.variables.getLocalVariableCollectionsAsync()).find((c) => c.name === COLLECTION_NAME) ||
    null;
if (!collection) collection = figma.variables.createVariableCollection(COLLECTION_NAME);
const modeId = collection.modes[0].modeId;
try {
  collection.renameMode(modeId, 'Default');
} catch (e) {}
const existing = new Map();
for (const id of collection.variableIds) {
  const v = await figma.variables.getVariableByIdAsync(id);
  if (v) existing.set(v.name, v);
}
const variables = {};
const varById = {};
async function variable(t, type, value, scopes) {
  let v = prev.variables[t.name] ? await figma.variables.getVariableByIdAsync(prev.variables[t.name]) : null;
  if (!v || v.variableCollectionId !== collection.id) v = existing.get(t.name) || null;
  if (!v) v = figma.variables.createVariable(t.name, collection, type);
  v.setValueForMode(modeId, value);
  v.scopes = scopes;
  try {
    v.setVariableCodeSyntax('WEB', `var(${codeName(t)})`);
  } catch (e) {}
  variables[t.name] = v.id;
  varById[t.name] = v;
  return v;
}
for (const c of T.colors)
  await variable(c, 'COLOR', { ...rgb(c.hex), a: 1 }, ['ALL_FILLS', 'STROKE_COLOR', 'EFFECT_COLOR']);
for (const s of T.space) await variable(s, 'FLOAT', s.v, ['GAP']);
for (const r of T.radius) await variable(r, 'FLOAT', r.v, ['CORNER_RADIUS']);

// ---- text styles (only for fonts installed in Figma) and effect styles
const textStyles = {};
const skippedFonts = [];
const localText = await figma.getLocalTextStylesAsync();
const localEffect = await figma.getLocalEffectStylesAsync();
const styleOf = async (id) => (id ? await figma.getStyleByIdAsync(id) : null);
for (const t of T.text) {
  if (!t.installed) {
    skippedFonts.push(`${t.family} ${t.style}`);
    continue;
  }
  const font = { family: t.family, style: t.style };
  try {
    await figma.loadFontAsync(font);
  } catch (e) {
    skippedFonts.push(`${t.family} ${t.style}`);
    continue;
  }
  let st = await styleOf(prev.textStyles[t.name]);
  if (!st) st = localText.find((x) => x.name === `${DATA.host}/${t.name}`) || null;
  if (!st) st = figma.createTextStyle();
  st.name = `${DATA.host}/${t.name}`;
  st.fontName = font;
  st.fontSize = t.size;
  st.lineHeight = t.lh == null ? { unit: 'AUTO' } : { unit: 'PIXELS', value: t.lh };
  st.letterSpacing = { unit: 'PIXELS', value: t.ls };
  textStyles[t.name] = st.id;
}
const effectStyles = {};
for (const s of T.shadows) {
  let st = await styleOf(prev.effectStyles[s.name]);
  if (!st) st = localEffect.find((x) => x.name === `${DATA.host}/${s.name}`) || null;
  if (!st) st = figma.createEffectStyle();
  st.name = `${DATA.host}/${s.name}`;
  st.effects = [
    {
      type: 'DROP_SHADOW',
      color: { ...rgb(s.hex), a: s.alpha },
      offset: { x: s.x, y: s.y },
      radius: s.blur,
      spread: s.spread,
      visible: true,
      blendMode: 'NORMAL',
    },
  ];
  effectStyles[s.name] = st.id;
}
const names = new Set([...T.colors, ...T.space, ...T.radius].map((t) => t.name));
const stale = Object.keys(prev.variables).filter((n) => !names.has(n));

// ---- the sheet
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
for (const old of page.children.filter((c) => c.getSharedPluginData(TAG, 'tokens') === DATA.runId))
  old.remove();
const section = figma.createSection();
section.name = 'Design tokens';
section.setSharedPluginData(TAG, 'tokens', DATA.runId);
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
const sheet = stack('Sheet', 'VERTICAL', 56, 1200);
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
  g.appendChild(text(`${title}  ·  ${count}`, 24, BOLD, INK, 100));
  fillX(g.children[0]);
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
head.appendChild(text('Design tokens', 56, BOLD, INK, 100));
head.appendChild(
  text(
    `Measured on the captured screens of ${DATA.host}. Layers are linked to these variables and styles.`,
    18,
    REG,
    MUTED,
    100,
  ),
);
fillX(head.children[0]);
fillX(head.children[1]);

if (T.colors.length) {
  const g = group('Colors', T.colors.length);
  const w = wrap(g);
  for (const c of T.colors) {
    const card = stack(c.name, 'VERTICAL', 6, 150);
    const sw = figma.createRectangle();
    sw.name = c.hex;
    sw.resize(150, 72);
    sw.cornerRadius = 10;
    sw.strokes = solid(LINE);
    const base = { type: 'SOLID', color: rgb(c.hex) };
    sw.fills = [
      varById[c.name] ? figma.variables.setBoundVariableForPaint(base, 'color', varById[c.name]) : base,
    ];
    card.appendChild(sw);
    card.appendChild(text(c.name, 13, BOLD, INK, 150));
    card.appendChild(text(`${c.hex}  ·  ${c.n}×`, 12, REG, MUTED, 150));
    w.appendChild(card);
  }
}
if (T.text.length) {
  const g = group('Text', T.text.length);
  for (const t of T.text) {
    const row = stack(t.name, 'HORIZONTAL', 24, 100);
    g.appendChild(row);
    fillX(row);
    row.counterAxisAlignItems = 'CENTER';
    row.appendChild(text(t.name, 13, BOLD, INK, 160));
    row.appendChild(
      text(
        `${t.family} ${t.style} · ${t.size}/${t.lh == null ? 'auto' : t.lh} · ${t.n}×`,
        12,
        REG,
        MUTED,
        260,
      ),
    );
    const sample = figma.createText();
    if (textStyles[t.name]) {
      sample.fontName = { family: t.family, style: t.style };
      sample.characters = 'The quick brown fox';
      await sample.setTextStyleIdAsync(textStyles[t.name]);
    } else {
      sample.fontName = REG;
      sample.characters = `${t.family} is not installed in Figma`;
      sample.fontSize = 14;
    }
    sample.fills = solid(textStyles[t.name] ? INK : MUTED);
    row.appendChild(sample);
  }
}
if (T.space.length) {
  const g = group('Spacing', T.space.length);
  for (const s of T.space) {
    const row = stack(s.name, 'HORIZONTAL', 16, 100);
    g.appendChild(row);
    fillX(row);
    row.counterAxisAlignItems = 'CENTER';
    row.appendChild(text(s.name, 13, BOLD, INK, 160));
    const bar = figma.createRectangle();
    bar.name = 'bar';
    bar.resize(Math.max(1, Math.min(s.v, 480)), 16);
    bar.fills = solid({ r: 0.15, g: 0.3, b: 0.75 });
    row.appendChild(bar);
    row.appendChild(text(`${s.v}px · ${s.n}×`, 12, REG, MUTED, 120));
  }
}
if (T.radius.length) {
  const g = group('Radius', T.radius.length);
  const w = wrap(g);
  for (const r of T.radius) {
    const card = stack(r.name, 'VERTICAL', 6, 100);
    const tile = figma.createRectangle();
    tile.name = 'tile';
    tile.resize(100, 64);
    tile.cornerRadius = Math.min(r.v, 32);
    tile.fills = solid({ r: 0.93, g: 0.95, b: 1 });
    tile.strokes = solid({ r: 0.15, g: 0.3, b: 0.75 });
    if (varById[r.name])
      for (const k of ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'])
        try {
          tile.setBoundVariable(k, varById[r.name]);
        } catch (e) {}
    card.appendChild(tile);
    card.appendChild(text(r.name, 13, BOLD, INK, 100));
    card.appendChild(text(`${r.v >= 999 ? 'full' : r.v + 'px'} · ${r.n}×`, 12, REG, MUTED, 100));
    w.appendChild(card);
  }
}
if (T.shadows.length) {
  const g = group('Shadows', T.shadows.length);
  const w = wrap(g);
  for (const s of T.shadows) {
    const card = stack(s.name, 'VERTICAL', 12, 160);
    const tile = figma.createRectangle();
    tile.name = 'tile';
    tile.resize(160, 80);
    tile.cornerRadius = 12;
    tile.fills = solid({ r: 1, g: 1, b: 1 });
    if (effectStyles[s.name]) await tile.setEffectStyleIdAsync(effectStyles[s.name]);
    card.appendChild(tile);
    card.appendChild(text(`${s.name} · ${s.blur}px blur · ${s.n}×`, 12, REG, MUTED, 160));
    w.appendChild(card);
  }
}
section.resizeWithoutConstraints(sheet.width + 240, sheet.height + 240);
section.x = 0;
section.y = 0;
return {
  collectionId: collection.id,
  variables,
  textStyles,
  effectStyles,
  sheetId: section.id,
  skippedFonts,
  stale,
};
