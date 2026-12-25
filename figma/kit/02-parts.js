// ---- one measured part → one layer
const comps = new Map(); // `set|variant` → component
const styles = new Map();
async function textStyle(id) {
  if (!styles.has(id)) {
    const s = await figma.getStyleByIdAsync(id);
    if (s) await figma.loadFontAsync(s.fontName);
    styles.set(id, s);
  }
  return styles.get(id);
}
const WEIGHTS = {
  100: 'Thin',
  200: 'Extra Light',
  300: 'Light',
  500: 'Medium',
  600: 'Semi Bold',
  700: 'Bold',
  800: 'Extra Bold',
  900: 'Black',
};
async function plainFont([, weight, , family]) {
  const style = WEIGHTS[Math.round(weight / 100) * 100] || 'Regular';
  for (const f of [
    { family, style },
    { family: 'Inter', style },
    { family: 'Inter', style: 'Regular' },
  ])
    try {
      await figma.loadFontAsync(f);
      return f;
    } catch (e) {}
  return null;
}

/** Width and height inside the parent. The layer is in its parent by now: only there can it fill. */
function setSize(n, p) {
  // An instance has the size of its component, except where it fills or has a width of its own.
  const keep = (v) => (n.type === 'INSTANCE' && v === 'hug' ? null : v);
  const [w, h] = [keep(p.w), keep(p.h)];
  if (typeof w === 'number' || typeof h === 'number') {
    n.resize(
      Math.max(0.01, typeof w === 'number' ? w : n.width),
      Math.max(0.01, typeof h === 'number' ? h : n.height),
    );
  }
  const mode = (v) => (v === 'fill' && !p.at ? 'FILL' : typeof v === 'number' ? 'FIXED' : 'HUG');
  if (p.at) n.layoutPositioning = 'ABSOLUTE';
  const auto = (n.layoutMode && n.layoutMode !== 'NONE') || n.type === 'TEXT';
  const set = (field, v) => {
    if (v !== null && (mode(v) !== 'HUG' || auto)) n[field] = mode(v);
  };
  if (n.type === 'TEXT') n.textAutoResize = w === 'hug' ? 'WIDTH_AND_HEIGHT' : 'HEIGHT';
  set('layoutSizingHorizontal', w);
  if (n.type !== 'TEXT') set('layoutSizingVertical', h);
  if (p.at) [n.x, n.y] = p.at;
}

async function dress(n, p) {
  n.fills = p.fill ? [await paint(p.fill, 'fill')] : [];
  n.strokes = p.stroke ? [await paint(p.stroke, 'stroke')] : [];
  if (p.stroke) {
    n.strokesIncludedInLayout = true; // padding starts inside the border, as in CSS
    n.strokeAlign = 'INSIDE';
    if (Array.isArray(p.sw))
      ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'].forEach((f, i) => {
        n[f] = p.sw[i];
      });
    else n.strokeWeight = p.sw;
  }
  for (const f of ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'])
    await bind(n, f, p.r || 0, DATA.radius);
  n.opacity = p.opacity === undefined ? 1 : p.opacity;
  if (p.fx) await n.setEffectStyleIdAsync(p.fx);
  else
    n.effects = (p.shadow || []).map(([x, y, blur, spread, c, a]) => ({
      type: 'DROP_SHADOW',
      offset: { x, y },
      radius: blur,
      spread,
      color: { ...rgb(c), a },
      visible: true,
      blendMode: 'NORMAL',
    }));
}

/** Fills a frame or component with a measured part. `props` collects the layers a component property controls. */
async function fillFrame(n, p, props) {
  for (const c of [...n.children]) c.remove();
  n.layoutMode = p.dir === 'H' ? 'HORIZONTAL' : 'VERTICAL';
  n.counterAxisAlignItems = p.align;
  n.primaryAxisAlignItems = p.justify;
  // A picture ends where the round corners do.
  n.clipsContent = !!p.r && !p.ring && p.kids.some((k) => k.p === 'image');
  await bind(n, 'itemSpacing', p.gap, DATA.space);
  const sides = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];
  for (const [i, f] of sides.entries()) await bind(n, f, p.pad[i], DATA.space);
  await dress(n, p);
  for (const k of p.kids) await draw(k, n, props);
  if (p.ring) {
    const ring = figma.createFrame();
    ring.name = 'Focus ring';
    n.appendChild(ring);
    ring.layoutPositioning = 'ABSOLUTE';
    ring.constraints = { horizontal: 'STRETCH', vertical: 'STRETCH' };
    ring.fills = [];
    ring.strokes = [await paint(p.ring.c, 'stroke')];
    ring.strokeAlign = 'OUTSIDE';
    ring.strokeWeight = p.ring.w;
    for (const f of ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'])
      await bind(ring, f, p.r || 0, DATA.radius);
    ringed.push(ring);
  }
}
let ringed = [];
/** A ring is as large as the component, which is only known when everything is in it. */
function fitRings(n) {
  for (const r of ringed) {
    r.x = r.y = 0;
    r.resize(Math.max(1, n.width), Math.max(1, n.height));
  }
  ringed = [];
}

async function recolor(inst, color) {
  const drawn = inst.findAll((x) => 'fills' in x || 'strokes' in x);
  const all = new Set();
  const solids = (n, k) =>
    Array.isArray(n[k]) ? n[k].filter((p) => p.type === 'SOLID' && p.visible !== false) : [];
  for (const n of drawn)
    for (const k of ['fills', 'strokes'])
      for (const p of solids(n, k))
        all.add([p.color.r, p.color.g, p.color.b].map((v) => v.toFixed(2)).join());
  if (all.size !== 1) return; // an icon in several colours keeps them
  const p = await paint(color, 'icon');
  for (const n of drawn) for (const k of ['fills', 'strokes']) if (solids(n, k).length) n[k] = [p];
}

let spare = null;
/** Stands in for an icon that is not among the icon components. */
function placeholder() {
  report.placeholders++;
  if (spare) return spare;
  spare = [...icons.keys()].find((c) => get(c, 'spare'));
  if (spare || !iconSection) return spare;
  spare = figma.createComponent();
  spare.name = 'Icon / Placeholder';
  spare.resize(24, 24);
  spare.fills = [];
  put(spare, 'spare', '1');
  const dot = figma.createEllipse();
  dot.name = 'Shape';
  dot.resize(16, 16);
  dot.fills = [];
  dot.strokes = [{ type: 'SOLID', color: rgb('#8a8f98') }];
  dot.strokeWeight = 1.5;
  spare.appendChild(dot);
  dot.x = dot.y = 4;
  dot.constraints = { horizontal: 'SCALE', vertical: 'SCALE' };
  iconSection.appendChild(spare);
  spare.x = 40;
  spare.y = 40;
  icons.set(spare, []);
  return spare;
}
const iconFor = (src) => iconAt(src) || placeholder();

const frames = new Map();
/** The picture that was captured at a place on a screen. */
async function pictureAt([frameId, x, y, w, h]) {
  if (!frames.has(frameId)) {
    const f = await figma.getNodeByIdAsync(frameId);
    frames.set(
      frameId,
      f && f.absoluteBoundingBox ? { at: f.absoluteBoundingBox, all: f.findAll(isPicture) } : null,
    );
  }
  const f = frames.get(frameId);
  if (!f) return null;
  let best = null;
  let off = Math.max(6, 0.1 * Math.max(w, h));
  for (const n of f.all) {
    const b = n.absoluteBoundingBox;
    if (!b) continue;
    const d = Math.max(
      Math.abs(b.x - f.at.x + b.width / 2 - x - w / 2),
      Math.abs(b.y - f.at.y + b.height / 2 - y - h / 2),
    );
    if (d < off) {
      best = n;
      off = d;
    }
  }
  return best && best.fills.filter((p) => p.type === 'IMAGE');
}
const MARKS = {
  check: 'M 0.15 0.55 L 0.4 0.8 L 0.85 0.25',
  chevron: 'M 0.2 0.35 L 0.5 0.65 L 0.8 0.35',
};

async function draw(p, parent, props) {
  let n;
  if (p.p === 'frame') {
    n = figma.createFrame();
    n.name = p.name;
    parent.appendChild(n);
    await fillFrame(n, p, props);
  } else if (p.p === 'text') {
    n = figma.createText();
    const style = p.style ? await textStyle(p.style) : null;
    n.fontName = style ? style.fontName : await plainFont(p.f);
    n.characters = p.s;
    if (style) await n.setTextStyleIdAsync(style.id);
    else {
      n.fontSize = p.f[0];
      n.lineHeight = { unit: 'PIXELS', value: p.f[2] };
    }
    n.fills = [await paint(p.c, 'text')];
    if (p.u) n.textDecoration = 'UNDERLINE';
    if (p.al) n.textAlignHorizontal = p.al === 'right' ? 'RIGHT' : 'CENTER';
    parent.appendChild(n);
  } else if (p.p === 'icon') {
    const comp = iconFor(p.src);
    if (!comp) return;
    n = comp.createInstance();
    parent.appendChild(n);
    if (p.c) await recolor(n, p.c);
  } else if (p.p === 'image') {
    n = figma.createFrame();
    parent.appendChild(n);
    const picture = await pictureAt(p.src);
    n.fills = picture ? picture : [await paint(DATA.empty, 'fill')];
    for (const f of ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'])
      await bind(n, f, p.r || 0, DATA.radius);
  } else if (p.p === 'use') {
    const comp = comps.get(`${p.set}|${p.v}`);
    if (!comp) {
      missing.push(`${p.set}: ${p.v}`.slice(0, 80));
      return;
    }
    n = comp.createInstance();
    parent.appendChild(n);
    await fillUse(n, p);
  } else {
    n =
      p.p === 'line' ? figma.createRectangle() : p.p === 'dot' ? figma.createEllipse() : figma.createVector();
    parent.appendChild(n);
    if (MARKS[p.p]) {
      const k = p.w;
      n.vectorPaths = [
        {
          windingRule: 'NONE',
          data: MARKS[p.p].replace(/[\d.]+/g, (v) => String(Math.round(v * k * 100) / 100)),
        },
      ];
      n.fills = [];
      n.strokes = [await paint(p.c, 'icon')];
      n.strokeWeight = Math.max(1, Math.round(k / 8));
    } else n.fills = [await paint(p.c, p.p === 'line' ? 'stroke' : 'icon')];
  }
  n.name = p.name;
  // A drawn mark keeps the size of its path.
  if (!MARKS[p.p]) setSize(n, p);
  if (p.off) n.visible = false;
  if (p.prop && props) props.push({ name: p.prop, node: n, part: p });
}

/** An instance with the words and icons it has at this place. */
async function fillUse(inst, p) {
  if (p.icons)
    for (const [side, key] of [
      ['leading', 'lead'],
      ['trailing', 'trail'],
    ])
      showIcon(inst, side, !!p.icons[key]);
  if (p.icons) {
    const shown = inOrder(pick(inst, (n) => n.type === 'INSTANCE'));
    const want = [p.icons.lead, p.icons.trail].filter(Boolean);
    if (shown.length === want.length) for (const [i, n] of shown.entries()) setIcon(n, iconFor(want[i]));
  }
  const texts = inOrder(pick(inst, isText));
  if (p.s && p.s.length === texts.length)
    for (const [i, t] of texts.entries()) if (p.s[i]) await setText(t, p.s[i]);
}
