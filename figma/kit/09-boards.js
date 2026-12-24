// Sets inside an old board go back to their Section (all of them, not only this run's) before the old boards are removed.
for (const s of sections.values())
  for (const c of s.children.filter((x) => x.getSharedPluginData(TAG, 'kitCaption')))
    for (const set of c.findAll ? c.findAll((x) => x.type === 'COMPONENT_SET') : []) s.appendChild(set);
for (const s of sections.values())
  for (const c of s.children.filter((x) => x.getSharedPluginData(TAG, 'kitCaption'))) c.remove();

const wl = (c) => {
  const f = (v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
};
const ratio = (a, b) => {
  const x = wl(a);
  const y = wl(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const LIGHT = rgb(DATA.palette.light);
const DARK = rgb(DATA.palette.dark);
const solidOf = (n) => {
  const p = Array.isArray(n.fills)
    ? n.fills.find(
        (x) => x.type === 'SOLID' && x.visible !== false && (x.opacity === undefined ? 1 : x.opacity) >= 0.5,
      )
    : null;
  return p ? p.color : null;
};
// What is behind a text: the nearest ancestor inside the component with a solid fill, else the surface band.
const behindOf = (t, comp, band) => {
  for (let p = t.parent; p; p = p.parent) {
    const f = solidOf(p);
    if (f) return f;
    if (p === comp) break;
  }
  return band;
};

const cursor = new Map();
const rights = new Map();
const countOf = new Map();
for (const { set } of results) countOf.set(catOf(set), (countOf.get(catOf(set)) ?? 0) + 1);
const lowContrast = [];
const blank = [];
let bands = 0;
for (const { set, cs } of results) {
  const section = sectionFor(catOf(set));
  if (!cursor.has(catOf(set))) {
    const lv = [...new Set(results.filter((r) => catOf(r.set) === catOf(set)).map((r) => r.set.level))];
    const h = await put(section, 'category header', {
      Title: catOf(set),
      Count: `${countOf.get(catOf(set))} ${countOf.get(catOf(set)) === 1 ? 'component' : 'components'}`,
      Description: lv.join(' · '),
    });
    h.x = PAD;
    h.y = PAD;
    cursor.set(catOf(set), PAD + h.height + GAP * 2);
  }
  const y = cursor.get(catOf(set));
  const g = set.grid;
  const [gw, gh] = g.size;
  const bt = await put(section, 'component block title', {
    Title: set.name,
    Description: set.description.slice(0, 160) || `${set.variants.length} variants`,
  });
  bt.x = PAD;
  bt.y = y;
  const board = figma.createFrame();
  board.name = `${set.name} · Component + Labels`;
  board.fills = [];
  board.clipsContent = false;
  board.resize(gw, gh);
  board.setSharedPluginData(TAG, 'kitCaption', DATA.runId);
  section.appendChild(board);
  board.x = PAD;
  board.y = y + bt.height + GAP;

  // the documentation card, to the right of the board
  const DOC_X = PAD + Math.max(gw, 1030) + 64;
  if (set.doc) {
    const card = pieceNodes['doc card'].clone();
    section.appendChild(card);
    card.setSharedPluginData(TAG, 'kitCaption', DATA.runId);
    const fill = async (layer, parent, chars) => {
      const t = parent.findOne((x) => x.type === 'TEXT' && x.name === layer);
      if (!t) throw new Error(`LMC-TPL-002 piece doc card has no text layer ${layer}`);
      const f = t.fontName === figma.mixed ? t.getRangeFontName(0, 1) : t.fontName;
      await figma.loadFontAsync(f);
      t.characters = chars;
    };
    await fill('Name', card, set.doc.name);
    for (const [label, key] of DOC_FIELDS) {
      const f = card.findOne((x) => x.name === label);
      if (!f) throw new Error(`LMC-TPL-002 piece doc card has no field ${label}`);
      await fill('Value', f, set.doc[key]);
    }
    card.x = DOC_X;
    card.y = y;
  }

  // surface bands first (behind everything), one per row
  for (const [label, surface, ry, rh] of g.rows) {
    const b = await put(board, surface === 'Dark' ? 'surface dark' : 'surface light', {});
    b.name = `${surface} · ${label}`;
    b.resize(g.band[1], rh);
    b.x = g.band[0];
    b.y = ry;
    b.fills = solid(surface === 'Dark' ? DARK : LIGHT);
    bands++;
  }
  for (const [title, gy] of g.groups) {
    const d = await put(board, 'group divider', { Title: title });
    d.x = 0;
    d.y = gy;
    try {
      d.resize(gw, d.height);
    } catch (e) {}
  }
  for (const [label, c, w] of g.cols) {
    const l = await put(board, 'column label', { Label: label });
    try {
      l.resize(Math.max(60, w), l.height);
    } catch (e) {}
    l.x = c;
    l.y = 0;
  }
  for (const [label, surface, ry, rh] of g.rows) {
    const l = await put(board, 'row label', { Label: `${surface} · ${label}`.slice(0, 40) });
    l.x = 0;
    l.y = ry + Math.max(0, (rh - l.height) / 2);
  }

  // the component set sits over the bands, transparent, its variants at their cells
  board.appendChild(cs);
  cs.layoutMode = 'NONE';
  cs.fills = [];
  cs.strokes = [];
  cs.cornerRadius = 0;
  cs.resize(gw, gh);
  cs.x = 0;
  cs.y = 0;
  const byName = new Map(cs.children.map((c) => [c.name, c]));
  const rowOf = new Map();
  g.rows.forEach((r) => rowOf.set(r[2], r));
  for (const [vkey, cx, cy] of g.cells) {
    const c = byName.get(vkey);
    if (!c) continue;
    c.clipsContent = true;
    c.x = cx;
    c.y = cy;
    // contrast: text against the component's own fill, or against the band behind it
    const texts = c.findAll((x) => x.type === 'TEXT' && x.visible !== false);
    if (!texts.length) continue;
    const row = [...rowOf.values()].filter((r) => cy >= r[2] && cy < r[2] + r[3])[0];
    const band = row && row[1] === 'Dark' ? DARK : LIGHT;
    let worst = 21;
    for (const t of texts) {
      const tc = solidOf(t);
      if (tc) worst = Math.min(worst, ratio(tc, behindOf(t, c, band)));
    }
    // Only a small control with invisible text is removed; a large layer (card, bar) is reported, never removed.
    if (worst < 1.3 && c.width <= 600 && c.height <= 120) {
      if (blank.length < 20) blank.push(`${set.key}: ${vkey}`.slice(0, 80));
      c.remove();
    } else if (worst < 3 && lowContrast.length < 20) lowContrast.push(`${set.key}: ${vkey}`.slice(0, 80));
  }
  cursor.set(catOf(set), board.y + gh + 96);
  rights.set(
    catOf(set),
    Math.max(rights.get(catOf(set)) ?? 0, set.doc ? DOC_X + 360 : PAD + Math.max(gw, 1030)),
  );
}
// ---- what the site does not have: one row per section listing the catalog components that were not found
let notFoundRows = 0;
for (const [title, names] of Object.entries(DATA.notFound || {})) {
  if (!names.length) continue;
  const section = sectionFor(title);
  if (!cursor.has(title)) {
    const h = await put(section, 'category header', {
      Title: title,
      Count: '0 components',
      Description: 'None of this section was found on the site.',
    });
    h.x = PAD;
    h.y = PAD;
    cursor.set(title, PAD + h.height + GAP * 2);
  }
  const row = figma.createFrame();
  row.name = 'Not found on this site';
  row.fills = solid({ r: 1, g: 1, b: 1 });
  row.cornerRadius = 8;
  row.layoutMode = 'VERTICAL';
  row.itemSpacing = 4;
  row.paddingTop = row.paddingBottom = 12;
  row.paddingLeft = row.paddingRight = 16;
  row.counterAxisSizingMode = 'FIXED';
  row.primaryAxisSizingMode = 'AUTO';
  row.resize(1030, 40);
  row.counterAxisSizingMode = 'FIXED';
  row.primaryAxisSizingMode = 'AUTO';
  const mk = async (chars, font, size, color) => {
    await figma.loadFontAsync(font);
    const t = figma.createText();
    t.fontName = font;
    t.fontSize = size;
    t.characters = chars;
    t.fills = solid(color);
    row.appendChild(t);
    t.layoutSizingHorizontal = 'FILL';
  };
  await mk('Not found on this site', BOLD, 13, INK);
  await mk(names.join(' · ').slice(0, 280), REG, 12, MUTED);
  section.appendChild(row);
  row.setSharedPluginData(TAG, 'kitCaption', DATA.runId);
  row.x = PAD;
  row.y = cursor.get(title);
  cursor.set(title, row.y + row.height + 96);
  rights.set(title, Math.max(rights.get(title) ?? 0, PAD + 1030));
  notFoundRows++;
}
const touched = {};
for (const [cat, s] of [...sections]) {
  if (!s.children.length) {
    s.remove();
    sections.delete(cat);
    continue;
  }
  if (!cursor.has(cat)) continue;
  s.resizeWithoutConstraints(rights.get(cat) + PAD, cursor.get(cat) - 96 + PAD);
  touched[cat] = s.id;
}

// ---- stack every lmcap section of the page: kit categories, then icons, then the other patterns
const tagged = page.children
  .filter((c) => c.type === 'SECTION')
  .map((c) => {
    const k = c.getSharedPluginData(TAG, 'kitSection');
    const rank = k
      ? /^\d\d · /.test(k)
        ? Number(k.slice(0, 2)) - 2
        : CATEGORIES.indexOf(k)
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
for (const n of plainMade) n.remove();
return {
  sections: Object.fromEntries([...sections].map(([k, s]) => [k, s.id])),
  sets: results.length,
  variants: variantsMade,
  states: statesMade,
  labels,
  renamed: renamedLayers,
  autoApplied,
  autoAbsolute,
  booleans,
  clipped,
  notFoundRows,
  bands,
  lowContrast,
  blank,
  missing,
  ...(removedSections ? { removed: removedSections } : {}),
};
