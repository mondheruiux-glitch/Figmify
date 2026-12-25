// lmcap organize · tokens: two variable collections (primitives, and the roles that point at them), text and effect
// styles, and the Design tokens page with one Section per group.
// Only touches what lmcap made: collections, variables and styles are found by the IDs stored in the run.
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

// ---- collections and variables
const local = await figma.variables.getLocalVariableCollectionsAsync();
/** The run's own collection, or the one an earlier run of the same site made, so a rerun never adds a second copy. */
async function collectionOf(id, name, oldName) {
  const known = id ? await figma.variables.getVariableCollectionByIdAsync(id) : null;
  const col =
    known ||
    local.find((c) => c.name === name) ||
    local.find((c) => c.name === oldName) ||
    figma.variables.createVariableCollection(name);
  try {
    col.name = name;
    col.renameMode(col.modes[0].modeId, 'Default');
  } catch (e) {}
  const byName = new Map();
  for (const v of col.variableIds) {
    const x = await figma.variables.getVariableByIdAsync(v);
    if (x) byName.set(x.name, x);
  }
  return { col, byName, modeId: col.modes[0].modeId };
}
const variables = {};
const varOf = {};
async function variable(home, t, type, value, scopes) {
  let v = prev.variables[t.name] ? await figma.variables.getVariableByIdAsync(prev.variables[t.name]) : null;
  if (!v || v.variableCollectionId !== home.col.id) v = home.byName.get(t.name) || null;
  if (!v) v = figma.variables.createVariable(t.name, home.col, type);
  v.setValueForMode(home.modeId, value);
  v.scopes = scopes;
  try {
    v.description = t.about || '';
    v.setVariableCodeSyntax('WEB', `var(${t.code})`);
  } catch (e) {}
  variables[t.name] = v.id;
  varOf[t.name] = v;
}
const primitives = await collectionOf(DATA.collectionId, `Primitives · ${DATA.host}`, `lmcap · ${DATA.host}`);
for (const c of DATA.colors) await variable(primitives, c, 'COLOR', { ...rgb(c.hex), a: 1 }, c.scopes);
for (const t of DATA.space) await variable(primitives, t, 'FLOAT', t.v, ['GAP']);
for (const t of DATA.radius) await variable(primitives, t, 'FLOAT', t.v, ['CORNER_RADIUS']);
let semantic = null;
if (DATA.semantic.length) {
  semantic = await collectionOf(DATA.semanticId, `Semantic · ${DATA.host}`);
  for (const t of DATA.semantic)
    await variable(semantic, t, 'COLOR', figma.variables.createVariableAlias(varOf[t.ref]), t.scopes);
}

// ---- text and effect styles
const textStyles = {};
const skippedFonts = new Set();
const localText = await figma.getLocalTextStylesAsync();
const localEffect = await figma.getLocalEffectStylesAsync();
const styleOf = async (id, list, name) =>
  (id && (await figma.getStyleByIdAsync(id))) || list.find((x) => x.name === name) || null;
for (const t of DATA.text) {
  if (t.missing) skippedFonts.add(t.missing);
  try {
    await figma.loadFontAsync(t.font);
  } catch (e) {
    skippedFonts.add(`${t.font.family} ${t.font.style}`);
    continue;
  }
  const name = `${DATA.host}/${t.name}`;
  const st = (await styleOf(prev.textStyles[t.name], localText, name)) || figma.createTextStyle();
  st.name = name;
  st.fontName = t.font;
  st.fontSize = t.size;
  st.lineHeight = t.lh == null ? { unit: 'AUTO' } : { unit: 'PIXELS', value: t.lh };
  st.letterSpacing = { unit: 'PIXELS', value: t.ls };
  st.description = [
    t.about,
    t.missing ? `Substitute: Figma does not have ${t.missing}. Captured texts are not linked to it.` : '',
  ]
    .filter(Boolean)
    .join('\n');
  textStyles[t.name] = st.id;
}
const effectStyles = {};
for (const s of DATA.shadows) {
  const name = `${DATA.host}/${s.name}`;
  const st = (await styleOf(prev.effectStyles[s.name], localEffect, name)) || figma.createEffectStyle();
  st.name = name;
  st.effects = s.layers.map((l) => ({
    type: 'DROP_SHADOW',
    color: { ...rgb(l.hex), a: l.alpha },
    offset: { x: l.x, y: l.y },
    radius: l.blur,
    spread: l.spread,
    visible: true,
    blendMode: 'NORMAL',
  }));
  effectStyles[s.name] = st.id;
}
const now = new Set(Object.values(variables));
const stale = Object.keys(prev.variables).filter((n) => !now.has(prev.variables[n]));

// ---- the page: one Section per group
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
for (const old of page.children.filter((c) => c.getSharedPluginData(TAG, 'tokens') === DATA.runId))
  old.remove();

const ACCENT = { r: 0.15, g: 0.3, b: 0.75 };
const WIDTH = 1440;
const PAD = 80;
const fillX = (n) => {
  try {
    n.layoutSizingHorizontal = 'FILL';
  } catch (e) {}
  return n;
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
const add = (parent, child) => {
  parent.appendChild(child);
  return child;
};
let top = 0;
let first = null;
/** A Section with a white sheet: a title, what the group is for, then what `draw` adds. */
async function group(title, about, draw) {
  const section = figma.createSection();
  section.name = title;
  section.setSharedPluginData(TAG, 'tokens', DATA.runId);
  section.fills = solid({ r: 0.965, g: 0.966, b: 0.972 });
  page.appendChild(section);
  const sheet = stack(title, 'VERTICAL', 40, WIDTH);
  sheet.paddingTop = sheet.paddingBottom = sheet.paddingLeft = sheet.paddingRight = PAD;
  sheet.fills = solid({ r: 1, g: 1, b: 1 });
  sheet.cornerRadius = 24;
  section.appendChild(sheet);
  sheet.x = sheet.y = 80;
  const head = fillX(add(sheet, stack('Title', 'VERTICAL', 12, 100)));
  fillX(add(head, text(title, first ? 40 : 64, BOLD, INK, 100)));
  fillX(add(head, text(about, 18, REG, MUTED, 100)));
  if (draw) await draw(sheet);
  section.resizeWithoutConstraints(sheet.width + 160, sheet.height + 160);
  section.x = 0;
  section.y = top;
  top += section.height + 160;
  if (!first) first = section;
}
function wrap(parent, name) {
  const w = stack(name, 'HORIZONTAL', 24, 100);
  w.layoutWrap = 'WRAP';
  w.counterAxisSpacing = 32;
  return fillX(add(parent, w));
}
/** Name, then the lines about it. */
function caption(card, name, lines, width) {
  card.appendChild(text(name, 14, BOLD, INK, width));
  for (const l of lines.filter(Boolean)) card.appendChild(text(l, 12, REG, MUTED, width));
}
function swatch(t, width, height) {
  const r = figma.createRectangle();
  r.name = t.hex;
  r.resize(width, height);
  r.cornerRadius = 12;
  r.strokes = solid(LINE);
  r.fills = [
    figma.variables.setBoundVariableForPaint({ type: 'SOLID', color: rgb(t.hex) }, 'color', varOf[t.name]),
  ];
  return r;
}
const title = (s) => s[0].toUpperCase() + s.slice(1);
/** Tokens by the folder in their name, in the order they come. */
function folders(list, depth) {
  const out = new Map();
  for (const t of list) {
    const key = t.name.split('/')[depth];
    out.set(key, [...(out.get(key) || []), t]);
  }
  return [...out];
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
await group(
  'Design tokens',
  `Measured on the captured screens of ${DATA.host}. Layers are linked to these variables and styles.\n` +
    [
      count(DATA.semantic.length, 'colour role', 'colour roles'),
      count(DATA.colors.length, 'colour', 'colours'),
      count(DATA.text.length, 'text style', 'text styles'),
      count(DATA.space.length, 'spacing step', 'spacing steps'),
      count(DATA.radius.length, 'radius', 'radii'),
      count(DATA.shadows.length, 'elevation', 'elevations'),
    ].join('  ·  '),
);

if (DATA.semantic.length)
  await group(
    'Semantic colours',
    'Use these. The name says what the colour is for; each one points at a primitive.',
    (sheet) => {
      for (const [name, list] of folders(DATA.semantic, 0)) {
        const g = fillX(add(sheet, stack(title(name), 'VERTICAL', 20, 100)));
        fillX(add(g, text(title(name), 24, BOLD, INK, 100)));
        const w = wrap(g, 'Tokens');
        for (const t of list) {
          const card = add(w, stack(t.name, 'VERTICAL', 6, 296));
          card.appendChild(swatch(t, 296, 88));
          caption(card, t.name, [`${t.ref}  ·  ${t.hex}`, t.contrast, t.used], 296);
        }
      }
    },
  );

if (DATA.colors.length)
  await group(
    DATA.semantic.length ? 'Primitive colours' : 'Colours',
    'Every colour of the site once, by hue, light to dark. The number is the lightness step.',
    (sheet) => {
      const groups = DATA.semantic.length ? folders(DATA.colors, 1) : [['Colours', DATA.colors]];
      for (const [name, list] of groups) {
        const g = fillX(add(sheet, stack(title(name), 'VERTICAL', 16, 100)));
        fillX(add(g, text(title(name), 24, BOLD, INK, 100)));
        const w = wrap(g, 'Tokens');
        for (const t of list) {
          const card = add(w, stack(t.name, 'VERTICAL', 6, 192));
          card.appendChild(swatch(t, 192, 64));
          caption(card, t.name, [t.hex, t.about, t.used], 192);
        }
      }
    },
  );

if (DATA.text.length)
  await group(
    'Typography',
    'Display for the largest titles, Heading and Title for sections, Body for reading, Label for controls, Caption for small notes.',
    async (sheet) => {
      for (const [name, list] of folders(DATA.text, 0)) {
        const g = fillX(add(sheet, stack(title(name), 'VERTICAL', 24, 100)));
        fillX(add(g, text(title(name), 24, BOLD, INK, 100)));
        for (const t of list) {
          const row = fillX(add(g, stack(t.name, 'HORIZONTAL', 32, 100)));
          row.counterAxisAlignItems = 'CENTER';
          const label = add(row, stack('About', 'VERTICAL', 6, 360));
          caption(
            label,
            t.name,
            [
              `${t.font.family} ${t.font.style}  ·  ${t.size}/${t.lh == null ? 'auto' : t.lh}${t.ls ? `  ·  ${t.ls} spacing` : ''}`,
              t.missing ? `Substitute for ${t.missing}, which Figma does not have` : '',
              t.about,
              t.used,
            ],
            360,
          );
          const sample = figma.createText();
          sample.name = 'Sample';
          if (textStyles[t.name]) {
            sample.fontName = t.font;
            sample.characters = 'The quick brown fox';
            await sample.setTextStyleIdAsync(textStyles[t.name]);
          } else {
            sample.fontName = REG;
            sample.characters = `${t.missing || t.font.family} is not in Figma`;
            sample.fontSize = 14;
          }
          sample.fills = solid(textStyles[t.name] ? INK : MUTED);
          fillX(add(row, sample));
        }
      }
    },
  );

const offScale = (n) =>
  n ? ` ${count(n, 'use', 'uses')} of other values stay as they are on the screens.` : '';
if (DATA.space.length)
  await group('Spacing', `Gaps and padding, in pixels.${offScale(DATA.raw.space)}`, (sheet) => {
    const g = fillX(add(sheet, stack('Scale', 'VERTICAL', 16, 100)));
    for (const t of DATA.space) {
      const row = fillX(add(g, stack(t.name, 'HORIZONTAL', 24, 100)));
      row.counterAxisAlignItems = 'CENTER';
      row.appendChild(text(t.name, 14, BOLD, INK, 160));
      row.appendChild(text(`${t.v}px`, 12, REG, MUTED, 64));
      const bar = figma.createRectangle();
      bar.name = 'Size';
      bar.resize(Math.max(1, Math.min(t.v, 480)), 16);
      bar.fills = solid(ACCENT);
      row.appendChild(bar);
      row.appendChild(text([t.used, t.about].filter(Boolean).join('  ·  '), 12, REG, MUTED, 480));
    }
  });

if (DATA.radius.length)
  await group('Radius', `Corners, from square to pill.${offScale(DATA.raw.radius)}`, (sheet) => {
    const w = wrap(sheet, 'Tokens');
    for (const t of DATA.radius) {
      const card = add(w, stack(t.name, 'VERTICAL', 6, 160));
      const tile = figma.createRectangle();
      tile.name = 'Corner';
      tile.resize(160, 96);
      tile.cornerRadius = Math.min(t.v, 48);
      tile.fills = solid({ r: 0.93, g: 0.95, b: 1 });
      tile.strokes = solid(ACCENT);
      for (const k of ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'])
        try {
          tile.setBoundVariable(k, varOf[t.name]);
        } catch (e) {}
      card.appendChild(tile);
      caption(card, t.name, [t.v >= 999 ? 'Fully round' : `${t.v}px`, t.about, t.v ? t.used : ''], 160);
    }
  });

if (DATA.shadows.length)
  await group('Elevation', 'Shadows as effect styles, from low to high.', async (sheet) => {
    const w = wrap(sheet, 'Tokens');
    w.itemSpacing = w.counterAxisSpacing = 48;
    for (const t of DATA.shadows) {
      const card = add(w, stack(t.name, 'VERTICAL', 16, 240));
      const tile = figma.createRectangle();
      tile.name = 'Surface';
      tile.resize(240, 120);
      tile.cornerRadius = 12;
      tile.fills = solid({ r: 1, g: 1, b: 1 });
      await tile.setEffectStyleIdAsync(effectStyles[t.name]);
      card.appendChild(tile);
      caption(
        card,
        t.name,
        [
          ...t.layers.map(
            (l) => `${l.x} ${l.y} ${l.blur} ${l.spread}  ·  ${l.hex} ${Math.round(l.alpha * 100)}%`,
          ),
          t.used,
        ],
        240,
      );
    }
  });

return {
  collectionId: primitives.col.id,
  ...(semantic ? { semanticId: semantic.col.id } : {}),
  variables,
  textStyles,
  effectStyles,
  sheetId: first.id,
  skippedFonts: [...skippedFonts].slice(0, 50).map((s) => s.slice(0, 80)),
  stale: stale.slice(0, 200),
};
