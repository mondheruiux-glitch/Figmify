// ---- one board for each component: what it is for, all variants with labels, sizes, anatomy, rules, accessibility
const REG = { family: 'Inter', style: 'Regular' };
let BOLD = { family: 'Inter', style: 'Semi Bold' };
await figma.loadFontAsync(REG);
try {
  await figma.loadFontAsync(BOLD);
} catch (e) {
  BOLD = REG;
}
const ink = (hex) => [{ type: 'SOLID', color: rgb(hex) }];
const INK = '#111318';
const MUTED = '#5b616e';
const LINE = '#e3e5ea';
const WIDTH = 1760;
const EDGE = 64;

function words(parent, chars, { size = 14, bold = false, color = INK, width = 'fill', name } = {}) {
  const t = figma.createText();
  t.fontName = bold ? BOLD : REG;
  t.characters = chars || '–';
  t.fontSize = size;
  t.lineHeight = { unit: 'PIXELS', value: Math.round(size * (size > 24 ? 1.2 : 1.5)) };
  t.fills = ink(color);
  t.name = name || chars.slice(0, 40) || 'Text';
  parent.appendChild(t);
  if (width === 'hug') t.textAutoResize = 'WIDTH_AND_HEIGHT';
  else {
    if (typeof width === 'number') t.resize(width, t.height);
    t.textAutoResize = 'HEIGHT';
    if (width === 'fill') t.layoutSizingHorizontal = 'FILL';
  }
  return t;
}
function box(parent, name, dir, gap, { pad = 0, fill, line, radius = 0, width = 'FILL' } = {}) {
  const f = figma.createFrame();
  f.name = name;
  f.layoutMode = dir;
  f.itemSpacing = gap;
  f.paddingTop = f.paddingRight = f.paddingBottom = f.paddingLeft = pad;
  f.fills = fill ? ink(fill) : [];
  if (line) f.strokes = ink(line);
  f.cornerRadius = radius;
  f.clipsContent = false;
  parent.appendChild(f);
  if (width === 'FILL') f.layoutSizingHorizontal = 'FILL';
  else f.layoutSizingHorizontal = 'HUG';
  f.layoutSizingVertical = 'HUG';
  return f;
}
function card(parent, title) {
  const f = box(parent, title, 'VERTICAL', 8, { pad: 24, fill: '#f8f9fb', line: LINE, radius: 16 });
  words(f, title, { size: 16, bold: true });
  return f;
}
const list = (parent, lines) => lines.forEach((l) => words(parent, l, { color: MUTED }));

/** All variants on light and dark bands, states across, with a label for each row and column. */
function matrix(parent, def, node) {
  const { rows, cols, cells } = def.grid;
  const LABEL = rows.length > 1 || rows[0].label !== 'Default' ? 184 : 0;
  const [PAD, GAP, HEAD] = [32, 40, 36];
  const all = def.variants.map((v) => comps.get(`${def.key}|${v.key}`));
  const wide = cols.map((_, c) =>
    Math.max(88, ...all.filter((_x, i) => cells[i][1] === c).map((n) => n.width)),
  );
  const high = rows.map((_, r) => Math.max(...all.filter((_x, i) => cells[i][0] === r).map((n) => n.height)));
  const x = [];
  wide.reduce((at, w, c) => ((x[c] = at), at + w + GAP), LABEL + PAD);
  const y = [];
  high.reduce((at, h, r) => ((y[r] = at), at + h + PAD * 2 + 8), HEAD);
  const width = x[x.length - 1] + wide[wide.length - 1] + PAD;
  const height = y[y.length - 1] + high[high.length - 1] + PAD * 2;
  const f = figma.createFrame();
  f.name = 'Variants';
  f.fills = [];
  f.clipsContent = false;
  parent.appendChild(f);
  f.resize(width, height);
  rows.forEach((row, r) => {
    const band = figma.createFrame();
    band.name = `${row.surface} surface`;
    f.appendChild(band);
    band.resize(width - LABEL, high[r] + PAD * 2);
    band.x = LABEL;
    band.y = y[r];
    band.cornerRadius = 16;
    band.fills = ink(row.surface === 'Dark' ? DATA.palette.dark : DATA.palette.light);
    band.strokes = ink(LINE);
    if (LABEL) {
      const t = words(f, row.label, { size: 13, bold: true, width: LABEL - 24 });
      t.x = 0;
      t.y = y[r] + PAD + high[r] / 2 - t.height / 2;
    }
  });
  if (cols.length > 1)
    cols.forEach((label, c) => {
      const t = words(f, label, { size: 13, color: MUTED, width: 'hug' });
      t.x = x[c];
      t.y = 0;
    });
  f.appendChild(node);
  if (node.type === 'COMPONENT_SET') {
    node.layoutMode = 'NONE';
    node.fills = [];
    node.strokes = [];
    node.clipsContent = false;
    node.x = LABEL;
    node.y = HEAD;
    node.resizeWithoutConstraints(width - LABEL, height - HEAD);
  }
  all.forEach((n, i) => {
    const [r, c] = cells[i];
    const left = node.type === 'COMPONENT_SET' ? [LABEL, HEAD] : [0, 0];
    n.x = x[c] - left[0];
    n.y = Math.round(y[r] + PAD + (high[r] - n.height) / 2) - left[1];
  });
  return f;
}

async function board(section, def, node) {
  const b = figma.createFrame();
  section.appendChild(b);
  b.name = def.name;
  put(b, 'kitBoard', def.key);
  b.layoutMode = 'VERTICAL';
  b.itemSpacing = 40;
  b.paddingTop = b.paddingRight = b.paddingBottom = b.paddingLeft = EDGE;
  b.cornerRadius = 24;
  b.fills = ink('#ffffff');
  b.strokes = ink(LINE);
  b.resize(WIDTH, 100);
  b.layoutSizingHorizontal = 'FIXED';
  b.layoutSizingVertical = 'HUG';
  const d = def.doc;
  const head = box(b, 'Heading', 'VERTICAL', 8);
  words(head, def.level, { size: 14, bold: true, color: MUTED });
  words(head, def.name, { size: 40, bold: true });
  words(head, d.purpose, { size: 18, color: MUTED });
  const n = def.variants.length;
  words(
    head,
    `${n} ${n === 1 ? 'variant' : 'variants'} · seen ${def.uses}× on ${def.screens} ${def.screens === 1 ? 'screen' : 'screens'}`,
    { color: MUTED },
  );
  const shown = matrix(b, def, node);
  if (shown.width + EDGE * 2 > WIDTH) {
    b.resize(shown.width + EDGE * 2, b.height);
    b.layoutSizingVertical = 'HUG'; // a resize fixes both sides
  }

  const facts = box(b, 'Specification', 'HORIZONTAL', 24);
  const sizes = card(facts, 'Sizes');
  for (const [i, row] of [['Size', 'Height', 'Padding', 'Gap', 'Radius', 'Text'], ...d.sizes].entries()) {
    const r = box(sizes, i ? row[0] : 'Head', 'HORIZONTAL', 8);
    for (const cell of row) words(r, cell, { size: 13, bold: !i, color: i ? MUTED : INK });
  }
  list(
    card(facts, 'Anatomy'),
    d.anatomy.map((a, i) => `${i + 1}. ${a}`),
  );
  list(card(facts, 'Properties'), d.properties.length ? d.properties : ['This component has no properties.']);

  const rules = box(b, 'Usage', 'HORIZONTAL', 24);
  list(card(rules, 'Do'), [d.use]);
  list(card(rules, 'Do not'), [d.avoid]);
  list(card(rules, 'Behavior'), [d.behavior]);

  const more = box(b, 'Quality', 'HORIZONTAL', 24);
  const states = card(more, 'States');
  list(states, [`From site: ${d.fromSite.join(', ')}`]);
  if (d.notOnSite.length) list(states, [`Not on site: ${d.notOnSite.join(', ')}`]);
  list(states, d.notes);
  list(
    card(more, 'Accessibility'),
    def.a11y.length ? def.a11y : ['No problems found in contrast, focus, target size and names.'],
  );
  const used = card(more, 'Used in');
  for (const u of def.usedIn) {
    const t = words(used, u.name, { color: '#1a56db', name: 'Screen link' });
    if (await figma.getNodeByIdAsync(u.id)) t.hyperlink = { type: 'NODE', value: u.id };
  }
  if (!def.usedIn.length) list(used, ['Only inside other components.']);
  return b;
}

const GUTTER = 80;
const out = {};
for (const level of LEVELS) {
  const section = sections.get(level);
  const boards = [];
  for (const def of SETS.filter((s) => s.level === level))
    boards.push(await board(section, def, nodes.get(def.key)));
  const absent = DATA.absent[level] || [];
  if (absent.length || !boards.length) {
    const note = figma.createFrame();
    section.appendChild(note);
    note.name = 'Not on this site';
    put(note, 'kitBoard', 'absent');
    note.layoutMode = 'VERTICAL';
    note.itemSpacing = 8;
    note.paddingTop = note.paddingRight = note.paddingBottom = note.paddingLeft = EDGE;
    note.cornerRadius = 24;
    note.fills = ink('#ffffff');
    note.resize(WIDTH, 100);
    note.layoutSizingHorizontal = 'FIXED';
    note.layoutSizingVertical = 'HUG';
    words(note, 'Not on this site', { size: 24, bold: true });
    words(note, absent.length ? absent.join(', ') : 'No components of this level were found.', {
      color: MUTED,
    });
    boards.push(note);
  }
  // Two boards in a row, in reading order.
  const col = Math.max(...boards.map((b) => b.width));
  let y = 120;
  for (let i = 0; i < boards.length; i += 2) {
    const row = boards.slice(i, i + 2);
    row.forEach((b, c) => {
      b.x = 120 + c * (col + GUTTER);
      b.y = y;
    });
    y += Math.max(...row.map((b) => b.height)) + GUTTER;
  }
  for (const n of left.filter((x) => x.parent === section)) {
    n.x = 120;
    n.y = y;
    y += n.height + GUTTER;
  }
  section.resizeWithoutConstraints(
    240 + Math.min(2, boards.length) * (col + GUTTER) - GUTTER,
    y - GUTTER + 120,
  );
  out[level] = section.id;
}
stackSections(page);
return {
  sections: out,
  sets: SETS.length,
  variants: SETS.reduce((n, s) => n + s.variants.length, 0),
  missing: [...new Set(missing)].slice(0, 20),
  ...report,
};
