// lmcap organize · swap: puts an instance of the matching component in place of each control, card and bar on the
// screens, with its own words, icons and pictures. The screen must stay as it was: when a text would move by more than
// one pixel, or the size would change, the captured layer stays and the instance is removed again.
const DATA = __DATA__;
// @include fill
const TAG = 'lmcap';
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
const compPage = await figma.getNodeByIdAsync(DATA.componentsPageId);
await compPage.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
readIcons(compPage);

const comps = new Map();
for (const c of compPage.findAll((n) => n.type === 'COMPONENT')) {
  const key = c.getSharedPluginData(TAG, 'kitVariant');
  if (key) comps.set(key, c);
}
const out = { swapped: 0, inside: 0, undone: 0, notFound: 0 };
const MOVE = 1;

const frames = new Map();
/** Every layer of a captured frame with its box, outer layers first. */
async function layersOf(id) {
  if (frames.has(id)) return frames.get(id);
  const frame = await figma.getNodeByIdAsync(id);
  const list = [];
  const at = frame && frame.absoluteBoundingBox;
  const walk = (n) => {
    for (const c of n.children || []) {
      if (!own(c)) continue;
      const b = c.absoluteBoundingBox;
      if (b) list.push({ node: c, x: b.x - at.x, y: b.y - at.y, w: b.width, h: b.height });
      if (c.type !== 'INSTANCE') walk(c);
    }
  };
  if (at) walk(frame);
  frames.set(id, list);
  return list;
}
const standsIn = (n, id) => {
  for (let p = n; p; p = p.parent) if (p.id === id) return true;
  return false;
};
async function nodeAt(frameId, [x, y, w, h]) {
  let node = null;
  let best = Math.max(3, 0.04 * Math.max(w, h)) + 0.5;
  for (const l of await layersOf(frameId)) {
    const off = Math.max(Math.abs(l.x - x), Math.abs(l.y - y), Math.abs(l.w - w), Math.abs(l.h - h));
    if (off < best - 0.5) {
      node = l.node;
      best = off;
    }
  }
  return node;
}
/** Texts with their place inside the layer. */
const textsOf = (n) => {
  const o = n.absoluteBoundingBox;
  return inOrder(pick(n, isText)).map((t) => {
    const b = t.absoluteBoundingBox;
    return { t, x: b.x - o.x, y: b.y - o.y, w: b.width, h: b.height };
  });
};
/** A text has not moved when its left edge, middle or right edge is where it was. */
const still = (a, b) =>
  Math.min(Math.abs(a.x - b.x), Math.abs(a.x + a.w / 2 - b.x - b.w / 2), Math.abs(a.x + a.w - b.x - b.w)) <=
    MOVE && Math.abs(a.y + a.h / 2 - b.y - b.h / 2) <= MOVE;

/** Icons of a captured layer: the component for each place it was seen at. Null when a drawing has no component. */
function iconsIn(frameId, node, at) {
  const o = node.absoluteBoundingBox;
  const box = { x: o.x - at.x, y: o.y - at.y, w: o.width, h: o.height };
  const found = [];
  for (const [comp, places] of icons)
    for (const [f, x, y, w, h] of places)
      if (
        f === frameId &&
        x >= box.x - 1 &&
        y >= box.y - 1 &&
        x + w <= box.x + box.w + 1 &&
        y + h <= box.y + box.h + 1
      )
        found.push({ comp, x, y, w, h });
  const drawn = pick(node, (n) => /^(VECTOR|BOOLEAN_OPERATION|STAR|POLYGON)$/.test(n.type));
  for (const d of drawn) {
    const b = d.absoluteBoundingBox;
    const mid = [b.x - at.x + b.width / 2, b.y - at.y + b.height / 2];
    if (
      !found.some(
        (i) => mid[0] >= i.x - 1 && mid[1] >= i.y - 1 && mid[0] <= i.x + i.w + 1 && mid[1] <= i.y + i.h + 1,
      )
    )
      return null;
  }
  return found.sort((a, b) =>
    Math.abs(a.y + a.h / 2 - b.y - b.h / 2) > 6 ? a.y - b.y : a.x + a.w / 2 - b.x - b.w / 2,
  );
}
const solidIn = (n) => {
  for (const d of [n, ...(n.findAll ? n.findAll(() => true) : [])])
    for (const k of ['fills', 'strokes'])
      if (/VECTOR|BOOLEAN|ELLIPSE|RECTANGLE|LINE|STAR|POLYGON/.test(d.type) && Array.isArray(d[k])) {
        const p = d[k].find((x) => x.type === 'SOLID' && x.visible !== false);
        if (p) return p;
      }
  return null;
};

async function instancesIn(inst) {
  const list = pick(inst, (n) => n.type === 'INSTANCE');
  const done = [];
  for (const n of list) {
    const main = await n.getMainComponentAsync();
    if (main && iconIds.has(main.id)) done.push(n);
    else done.push(...(await instancesIn(n)));
  }
  return done;
}

/** Puts what the captured layer shows into the instance. False when the two are not made of the same things. */
async function dress(node, inst, frameId, was) {
  const frame = await figma.getNodeByIdAsync(frameId);
  const want = iconsIn(frameId, node, frame.absoluteBoundingBox);
  if (!want) return false;
  // A row: the icon before the label and the one after it are switched on or off.
  if (was.length === 1) {
    const o = node.absoluteBoundingBox;
    const f = frame.absoluteBoundingBox;
    const label = was[0].x + o.x - f.x + was[0].w / 2;
    showIcon(
      inst,
      'leading',
      want.some((i) => i.x + i.w / 2 < label),
    );
    showIcon(
      inst,
      'trailing',
      want.some((i) => i.x + i.w / 2 > label),
    );
  }
  const shown = inOrder(await instancesIn(inst));
  if (shown.length !== want.length) return false;
  for (const [i, n] of shown.entries()) {
    const main = await n.getMainComponentAsync();
    if (main.id !== want[i].comp.id) setIcon(n, want[i].comp);
  }
  const texts = inOrder(pick(inst, isText));
  if (texts.length !== was.length) return false;
  for (const [i, t] of texts.entries()) await setText(t, was[i].t.characters);
  const [from, to] = [inOrder(pick(node, isPicture)), inOrder(pick(inst, isPicture))];
  if (from.length !== to.length) return false;
  for (const [i, p] of to.entries()) p.fills = from[i].fills;
  return true;
}

async function swap(node, main, frameId) {
  const parent = node.parent;
  const was = textsOf(node);
  const { width, height } = node;
  const inst = main.createInstance();
  parent.insertChild(parent.children.indexOf(node), inst);
  let ok = false;
  try {
    const auto = parent.layoutMode && parent.layoutMode !== 'NONE';
    if (auto && node.layoutPositioning === 'ABSOLUTE') inst.layoutPositioning = 'ABSOLUTE';
    ok = await dress(node, inst, frameId, was);
    if (ok) {
      inst.minWidth = inst.maxWidth = null;
      if (Math.abs(inst.width - width) > 0.01 || Math.abs(inst.height - height) > 0.01)
        inst.resize(width, height);
      if (auto && inst.layoutPositioning !== 'ABSOLUTE')
        for (const k of ['layoutSizingHorizontal', 'layoutSizingVertical'])
          if (node[k] === 'FILL') inst[k] = 'FILL';
      if (!auto || inst.layoutPositioning === 'ABSOLUTE') {
        inst.x = node.x;
        inst.y = node.y;
        if (node.constraints) inst.constraints = node.constraints;
      }
      node.visible = false; // out of the way of the layout while the new one is measured
      const now = textsOf(inst);
      ok =
        Math.abs(inst.width - width) <= MOVE &&
        Math.abs(inst.height - height) <= MOVE &&
        now.length === was.length &&
        now.every((t, i) => still(t, was[i]));
      node.visible = true;
    }
  } catch (e) {
    ok = false;
    node.visible = true;
  }
  if (ok) node.remove();
  else inst.remove();
  return ok;
}

// Large ones first: a card brings the instances in it along.
const uses = DATA.uses
  .map(([variant, frame, ...box]) => ({ key: DATA.variants[variant], frameId: DATA.frames[frame], box }))
  .sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]);
const done = [];
const holds = (a, b) =>
  a.frameId === b.frameId &&
  b.box[0] >= a.box[0] - 1 &&
  b.box[1] >= a.box[1] - 1 &&
  b.box[0] + b.box[2] <= a.box[0] + a.box[2] + 1 &&
  b.box[1] + b.box[3] <= a.box[1] + a.box[3] + 1;
for (const u of uses) {
  if (done.some((d) => holds(d, u))) {
    out.inside++;
    continue;
  }
  const main = comps.get(u.key);
  const node = main && (await nodeAt(u.frameId, u.box));
  if (!node || node.removed || !standsIn(node, u.frameId)) {
    out.notFound++;
    continue;
  }
  if (node.type === 'INSTANCE') {
    out.inside++; // from an earlier run
    done.push(u);
  } else if (await swap(node, main, u.frameId)) {
    out.swapped++;
    done.push(u);
  } else out.undone++;
}
return out;
