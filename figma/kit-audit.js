// Read-only quality check of the Components page made by kit.js. It changes nothing.
// It counts what a design reviewer would look for: default layer names, overlaps, clipped text, missing docs,
// duplicate sets, low contrast, and whether the copies still look like the site (height, radius, fill, font size).
const DATA = __DATA__;
const TAG = 'lmcap';
const GENERIC =
  /^(frame|group|rectangle|vector|ellipse|line|polygon|star|union|subtract|intersect|exclude|boolean|image|svg|path|div|span)\s*\d*$/i;
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
const lum = (c) => {
  const f = (v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
};
const ratio = (a, b) => {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const solidOf = (n) => {
  const p = Array.isArray(n.fills)
    ? n.fills.find(
        (x) => x.type === 'SOLID' && x.visible !== false && (x.opacity === undefined ? 1 : x.opacity) >= 0.5,
      )
    : null;
  return p ? p.color : null;
};
const hex = (c) =>
  '#' +
  [c.r, c.g, c.b]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const cap = (list, s) => {
  if (list.length < 20) list.push(String(s).slice(0, 80));
};

const sections = page.children.filter(
  (c) => c.type === 'SECTION' && c.getSharedPluginData(TAG, 'kitSection'),
);
const sets = [];
for (const s of sections) for (const c of s.findAll((n) => n.type === 'COMPONENT_SET')) sets.push(c);
const comps = [];
for (const cs of sets) for (const c of cs.children) if (c.type === 'COMPONENT') comps.push(c);

let defaultNames = 0;
let absolute = 0;
let clipped = 0;
let contrastFails = 0;
let instancesEditable = 0;
const defaultList = [];
const clippedList = [];
const contrastList = [];
for (const c of comps) {
  const all = c.findAll(() => true);
  for (const n of all)
    if (GENERIC.test(n.name)) {
      defaultNames++;
      cap(defaultList, `${c.parent.name}: ${n.name}`);
    }
  if (all.some((n) => n.type === 'TEXT' || n.type === 'VECTOR')) instancesEditable++;
  if (!c.layoutMode || c.layoutMode === 'NONE') absolute++;
  const cb = c.absoluteBoundingBox;
  const bg = solidOf(c);
  for (const t of all.filter((x) => x.type === 'TEXT' && x.visible !== false)) {
    const tb = t.absoluteBoundingBox;
    if (c.clipsContent && cb && tb && (tb.x + tb.width > cb.x + cb.width + 1 || tb.x < cb.x - 1)) {
      clipped++;
      cap(clippedList, `${c.parent.name}: ${c.name}`);
    }
    const fg = solidOf(t);
    if (fg && bg && ratio(fg, bg) < 3) {
      contrastFails++;
      cap(contrastList, `${c.parent.name}: ${c.name}`);
    }
  }
}

// duplicates: two sets with one name
const seen = new Set();
let duplicates = 0;
const dupList = [];
for (const cs of sets) {
  if (seen.has(cs.name)) {
    duplicates++;
    cap(dupList, cs.name);
  }
  seen.add(cs.name);
}

// docs: every set has a doc card whose Name text is the set's name
const cards = new Set();
for (const s of sections)
  for (const card of s.findAll((n) => n.name === 'doc card')) {
    const t = card.findOne((x) => x.type === 'TEXT' && x.name === 'Name');
    if (t) cards.add(t.characters);
  }
let missingDocs = 0;
const docList = [];
if (DATA.expectDocs)
  for (const cs of sets)
    if (!cards.has(cs.name)) {
      missingDocs++;
      cap(docList, cs.name);
    }

// overlaps: boards, doc cards and not-found rows of one section never overlap
let overlaps = 0;
const overlapList = [];
for (const s of sections) {
  const blocks = s.children.filter((c) => c.getSharedPluginData(TAG, 'kitCaption'));
  const boxes = blocks.map((b) => ({ n: b, a: b.absoluteBoundingBox })).filter((x) => x.a);
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].a;
      const b = boxes[j].a;
      if (
        a.x < b.x + b.width - 1 &&
        b.x < a.x + a.width - 1 &&
        a.y < b.y + b.height - 1 &&
        b.y < a.y + a.height - 1
      ) {
        overlaps++;
        cap(overlapList, `${s.name}: ${boxes[i].n.name} / ${boxes[j].n.name}`);
      }
    }
}

// fidelity: height, corner radius, fill and label size of each set's default variant against the site's style
const off = [];
let checked = 0;
const byName = new Map(sets.map((cs) => [cs.name, cs]));
for (const f of DATA.fid || []) {
  const cs = byName.get(f.set);
  const c = cs && cs.children.find((x) => x.type === 'COMPONENT');
  if (!c) continue;
  checked++;
  const check = (field, figmaV, siteV, tol) => {
    if (siteV == null || figmaV == null) return;
    if (Math.abs(figmaV - siteV) > tol && off.length < 20)
      off.push({
        set: f.set.slice(0, 40),
        variant: c.name.slice(0, 40),
        field,
        figma: String(figmaV),
        site: String(siteV),
      });
  };
  check('height', Math.round(c.height), f.h, 1);
  const r = typeof c.cornerRadius === 'number' ? c.cornerRadius : 0;
  check('radius', r, f.radius >= 9999 ? null : f.radius, 1);
  const t = c.findOne((x) => x.type === 'TEXT');
  check('font size', t && typeof t.fontSize === 'number' ? t.fontSize : null, f.size, 1);
  const fill = solidOf(c);
  if (fill && f.bg && /^#[0-9a-f]{6}$/i.test(f.bg) && hex(fill).toLowerCase() !== f.bg.toLowerCase()) {
    const want = {
      r: parseInt(f.bg.slice(1, 3), 16) / 255,
      g: parseInt(f.bg.slice(3, 5), 16) / 255,
      b: parseInt(f.bg.slice(5, 7), 16) / 255,
    };
    // one colour step: each channel within 3/255
    if (
      Math.max(Math.abs(fill.r - want.r), Math.abs(fill.g - want.g), Math.abs(fill.b - want.b)) > 3 / 255 &&
      off.length < 20
    )
      off.push({
        set: f.set.slice(0, 40),
        variant: c.name.slice(0, 40),
        field: 'fill',
        figma: hex(fill),
        site: f.bg,
      });
  }
}

return {
  components: comps.length,
  sets: sets.length,
  instancesEditable,
  defaultNames,
  absolute,
  clipped,
  duplicates,
  overlaps,
  contrastFails,
  missingDocs,
  lists: {
    defaultNames: defaultList,
    clipped: clippedList,
    duplicates: dupList,
    overlaps: overlapList,
    contrast: contrastList,
    docs: docList,
  },
  fidelity: { checked, off },
};
