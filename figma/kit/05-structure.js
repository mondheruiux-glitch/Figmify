// ---- structure of each copy: meaningful layer names, and Auto Layout where the layers line up
// Names the capture gives (Frame 12, Vector 3, div, svg…) say nothing: they get a name from their role.
const GENERIC =
  /^(frame|group|rectangle|vector|ellipse|line|polygon|star|union|subtract|intersect|exclude|boolean|image|svg|path|div|span|p|a|li|ul|nav|section|article|header|footer|button|input|label|img|icon)\s*\d*$/i;
const SHAPES = ['VECTOR', 'BOOLEAN_OPERATION', 'ELLIPSE', 'RECTANGLE', 'LINE', 'POLYGON', 'STAR'];
const fsize = (t) => (typeof t.fontSize === 'number' ? t.fontSize : 0);
const isFieldSet = (set) => set.category === 'Forms' && !/checkbox|radio|switch/i.test(set.name);
const isHugSet = (set) =>
  ['Buttons', 'Links', 'Badges', 'Tabs'].includes(set.category) || /Navigation \/ Item|Tag$/.test(set.name);
let renamedLayers = 0;
let autoApplied = 0;
let autoAbsolute = 0;
function nameLayers(root, set, props) {
  const field = isFieldSet(set);
  const card = set.category === 'Cards';
  const textual = !field && !card;
  const all = root.findAll(() => true);
  let main = null;
  for (const t of all) if (t.type === 'TEXT' && (!main || fsize(t) > fsize(main))) main = t;
  const mb = main ? main.absoluteBoundingBox : null;
  const rb = root.absoluteBoundingBox;
  const rename = (n, name) => {
    if (n.name !== name) {
      n.name = name;
      renamedLayers++;
    }
  };
  let container = false;
  for (const n of all) {
    if (n.type === 'TEXT') {
      if (n === main)
        rename(
          n,
          field
            ? props && props.Content === 'Placeholder'
              ? 'Placeholder'
              : 'Input Content'
            : card
              ? 'Title'
              : 'Label',
        );
      else if (card) rename(n, 'Body');
      else if (GENERIC.test(n.name)) rename(n, 'Text');
      continue;
    }
    const a = n.absoluteBoundingBox;
    const hasText = !!(n.findOne && n.findOne((x) => x.type === 'TEXT'));
    const small = n.width <= 48 && n.height <= 48 && !hasText;
    if (Array.isArray(n.fills) && n.fills.some((p) => p.type === 'IMAGE'))
      rename(n, card ? 'Media' : 'Image');
    else if (
      small &&
      (SHAPES.includes(n.type) || ['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT'].includes(n.type)) &&
      a &&
      mb
    ) {
      const side = a.x + a.width / 2 < mb.x + mb.width / 2 ? 'Leading Icon' : 'Trailing Icon';
      rename(n, field ? 'Trailing Icon' : side);
    } else if (small && (SHAPES.includes(n.type) || n.type === 'GROUP')) rename(n, 'Icon');
    else if (!GENERIC.test(n.name)) continue;
    else if (SHAPES.includes(n.type)) {
      if (n.height <= 2 || n.width <= 2) rename(n, 'Divider');
      else if (rb && n.width >= rb.width * 0.9 && n.height >= rb.height * 0.9) rename(n, 'Background');
      else rename(n, 'Shape');
    } else if (hasText) {
      const first = !container && n.parent === root;
      container = container || first;
      rename(n, first ? (field ? 'Field Container' : 'Container') : 'Content');
    } else rename(n, n.width >= (rb ? rb.width * 0.9 : 1e9) ? 'Background' : 'Shape');
  }
  void textual;
}
// Children that sit on one row (or column) with an even gap become an Auto Layout frame that reproduces the
// same positions. Anything else stays as captured. `hug` is for the outermost frame of a button, badge or link.
function layOut(n, hug) {
  if (!['FRAME', 'COMPONENT'].includes(n.type)) return 'absolute';
  for (const c of n.children || []) if (c.type === 'FRAME') layOut(c, false);
  if (n.layoutMode && n.layoutMode !== 'NONE') return 'applied';
  const kids = (n.children || []).filter((c) => !hot(c));
  if (!kids.length || kids.length !== (n.children || []).length) return 'absolute';
  if (kids.some((c) => c.rotation)) return 'absolute';
  const r = kids.map((c) => ({ c, x: c.x, y: c.y, w: c.width, h: c.height }));
  const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const line = (axis) => {
    const pos = axis === 'x' ? 'x' : 'y';
    const len = axis === 'x' ? 'w' : 'h';
    const cross = axis === 'x' ? 'y' : 'x';
    const clen = axis === 'x' ? 'h' : 'w';
    const sorted = [...r].sort((a, b) => a[pos] - b[pos]);
    const centre = (e) => e[cross] + e[clen] / 2;
    if (sorted.some((e) => Math.abs(centre(e) - centre(sorted[0])) > 2)) return null;
    const gaps = [];
    for (let i = 1; i < sorted.length; i++) {
      const g = sorted[i][pos] - (sorted[i - 1][pos] + sorted[i - 1][len]);
      if (g < -1) return null;
      gaps.push(g);
    }
    const m = gaps.length ? med(gaps) : 0;
    if (gaps.some((g) => Math.abs(g - m) > 2)) return null;
    return { sorted, gap: Math.max(0, m), cross, clen };
  };
  const row = line('x');
  const col = row ? null : line('y');
  const plan = row || col;
  if (!plan) return 'absolute';
  const fw = n.width;
  const fh = n.height;
  const minX = Math.min(...r.map((e) => e.x));
  const minY = Math.min(...r.map((e) => e.y));
  const maxX = Math.max(...r.map((e) => e.x + e.w));
  const maxY = Math.max(...r.map((e) => e.y + e.h));
  const tops = plan.sorted.map((e) => e[plan.cross]);
  const bottoms = plan.sorted.map((e) => e[plan.cross] + e[plan.clen]);
  const same = (xs) => xs.every((v) => Math.abs(v - xs[0]) <= 1);
  n.layoutMode = row ? 'HORIZONTAL' : 'VERTICAL';
  n.itemSpacing = Math.round(plan.gap * 100) / 100;
  n.paddingLeft = Math.max(0, Math.round(minX));
  n.paddingRight = Math.max(0, Math.round(fw - maxX));
  n.paddingTop = Math.max(0, Math.round(minY));
  n.paddingBottom = Math.max(0, Math.round(fh - maxY));
  n.counterAxisAlignItems = same(tops) ? 'MIN' : same(bottoms) ? 'MAX' : 'CENTER';
  plan.sorted.forEach((e, i) => n.insertChild(i, e.c));
  n.primaryAxisSizingMode = hug ? 'AUTO' : 'FIXED';
  n.counterAxisSizingMode = hug ? 'AUTO' : 'FIXED';
  if (!hug) n.resize(fw, fh);
  else for (const c of kids) if (c.type === 'TEXT') c.textAutoResize = 'WIDTH_AND_HEIGHT';
  return 'applied';
}
function shape(comp, set, props) {
  nameLayers(comp, set, props);
  const res = layOut(comp, isHugSet(set));
  if (res === 'applied') autoApplied++;
  else autoAbsolute++;
}
