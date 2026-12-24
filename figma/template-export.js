// lmcap template export · read-only. Serializes the pieces on the "for claude" page as plain JSON, so they can be
// saved in the repo and installed into any Figma file (figma/template-install.js). Pictures are slots: not exported.
const DATA = __DATA__;
const r2 = (v) => Math.round(v * 100) / 100;
const hex = (c) =>
  '#' +
  [c.r, c.g, c.b]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const mixed = (v) => v === figma.mixed;
function paint(p) {
  const o = { type: p.type };
  if (p.visible === false) o.visible = false;
  if (p.opacity !== undefined && p.opacity !== 1) o.opacity = r2(p.opacity);
  if (p.type === 'SOLID') o.color = hex(p.color);
  else if (p.type === 'IMAGE') o.scaleMode = p.scaleMode;
  else if (p.type.startsWith('GRADIENT')) {
    o.stops = p.gradientStops.map((s) => ({ pos: r2(s.position), color: hex(s.color), a: r2(s.color.a) }));
    o.transform = p.gradientTransform.map((row) => row.map(r2));
  }
  return o;
}
const paints = (v) => (mixed(v) ? [] : v.map(paint));
function effect(e) {
  const o = { type: e.type, visible: e.visible };
  if (e.color) {
    o.color = hex(e.color);
    o.a = r2(e.color.a);
  }
  if (e.offset) ((o.x = e.offset.x), (o.y = e.offset.y));
  if (e.radius) o.radius = e.radius;
  if (e.spread) o.spread = e.spread;
  return o;
}
const PATHS = new Set(['VECTOR', 'STAR', 'POLYGON', 'LINE']);
const stats = { nodes: 0, text: 0, paths: 0, pathChars: 0, images: 0, instances: 0 };
function ser(n, parent) {
  stats.nodes++;
  const o = { id: n.id, t: n.type, n: n.name, x: r2(n.x), y: r2(n.y), w: r2(n.width), h: r2(n.height) };
  if (n.rotation) o.rot = r2(n.rotation);
  if (n.visible === false) o.hidden = true;
  if (n.opacity !== undefined && n.opacity !== 1) o.op = r2(n.opacity);
  if (n.blendMode && n.blendMode !== 'PASS_THROUGH' && n.blendMode !== 'NORMAL') o.blend = n.blendMode;
  if (n.type === 'INSTANCE') {
    stats.instances++;
    o.t = 'FRAME';
    o.inst = n.name;
  }
  if (n.type !== 'TEXT' && 'fills' in n) {
    const f = paints(n.fills);
    if (f.length) o.fills = f;
    stats.images += f.filter((p) => p.type === 'IMAGE').length;
  }
  if ('strokes' in n && n.strokes.length) {
    o.strokes = paints(n.strokes);
    if (!mixed(n.strokeWeight)) o.sw = n.strokeWeight;
    if (n.strokeAlign) o.sa = n.strokeAlign;
    if (n.dashPattern && n.dashPattern.length) o.dash = n.dashPattern;
  }
  if ('cornerRadius' in n) {
    if (mixed(n.cornerRadius))
      o.cr = [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius];
    else if (n.cornerRadius) o.cr = n.cornerRadius;
  }
  if ('effects' in n && n.effects.length) o.fx = n.effects.map(effect);
  if ('clipsContent' in n) o.clip = n.clipsContent;
  if (n.layoutMode && n.layoutMode !== 'NONE') {
    o.al = {
      mode: n.layoutMode,
      pri: n.primaryAxisSizingMode,
      cnt: n.counterAxisSizingMode,
      gap: n.itemSpacing,
      pad: [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft],
      pa: n.primaryAxisAlignItems,
      ca: n.counterAxisAlignItems,
    };
    if (n.layoutWrap === 'WRAP') o.al.wrap = true;
  }
  if (parent && parent.layoutMode && parent.layoutMode !== 'NONE') {
    o.ls = [n.layoutSizingHorizontal, n.layoutSizingVertical];
    if (n.layoutPositioning === 'ABSOLUTE') o.abs = true;
  } else if ('constraints' in n && n.constraints) o.cons = [n.constraints.horizontal, n.constraints.vertical];
  if (n.type === 'TEXT') {
    stats.text++;
    const segs = n.getStyledTextSegments([
      'fontName',
      'fontSize',
      'fills',
      'lineHeight',
      'letterSpacing',
      'textDecoration',
      'textCase',
    ]);
    o.text = {
      chars: n.characters,
      ah: n.textAlignHorizontal,
      av: n.textAlignVertical,
      auto: n.textAutoResize,
      segs: segs.map((s) => ({
        s: s.start,
        e: s.end,
        font: s.fontName,
        size: s.fontSize,
        fills: paints(s.fills),
        lh: s.lineHeight,
        ls: s.letterSpacing,
        ...(s.textDecoration !== 'NONE' ? { deco: s.textDecoration } : {}),
        ...(s.textCase !== 'ORIGINAL' ? { case: s.textCase } : {}),
      })),
    };
  }
  if (PATHS.has(n.type)) {
    o.paths = n.fillGeometry.map((g) => ({ d: g.data, wr: g.windingRule }));
    stats.paths += o.paths.length;
    stats.pathChars += o.paths.reduce((a, p) => a + p.d.length, 0);
    if (n.type === 'STAR') o.star = { points: n.pointCount, ratio: n.innerRadius };
  }
  if (n.type === 'ELLIPSE' && n.arcData) o.arc = n.arcData;
  if (n.type === 'BOOLEAN_OPERATION') o.bool = n.booleanOperation;
  if ('children' in n) o.kids = n.children.map((c) => ser(c, n));
  return o;
}
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (DATA.mode === 'list')
  return page.children.map((c) => ({
    id: c.id,
    name: c.name,
    type: c.type,
    w: Math.round(c.width),
    h: Math.round(c.height),
  }));
const out = {};
for (const id of DATA.ids) {
  const n = await figma.getNodeByIdAsync(id);
  if (!n) throw new Error(`missing node ${id}`);
  const before = { ...stats };
  const tree = ser(n, null);
  const chars = JSON.stringify(tree).length;
  out[id] =
    DATA.mode === 'measure'
      ? {
          name: n.name,
          chars,
          nodes: stats.nodes - before.nodes,
          text: stats.text - before.text,
          paths: stats.paths - before.paths,
          pathChars: stats.pathChars - before.pathChars,
          images: stats.images - before.images,
          instances: stats.instances - before.instances,
        }
      : tree;
}
return out;
