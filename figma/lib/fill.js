// Finds icon components by where the icon was seen, and puts words, icons and pictures into an instance.
const own = (n) => !n.getSharedPluginData('lmcap', 'hotspot');
const seen = (n) => n.visible !== false;
/** Layers of a node that can be seen, by a test. Nothing inside a match is looked at again. */
function pick(node, test) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (!own(c) || !seen(c)) continue;
      if (test(c)) out.push(c);
      else walk(c);
    }
  };
  walk(node);
  return out;
}
/** Reading order: rows from top to bottom, and from left to right in a row. */
function inOrder(list) {
  const mid = (n) => {
    const b = n.absoluteBoundingBox;
    return b ? [b.x + b.width / 2, b.y + b.height / 2] : [0, 0];
  };
  return list
    .map((n) => ({ n, at: mid(n) }))
    .sort((a, b) => (Math.abs(a.at[1] - b.at[1]) > 6 ? a.at[1] - b.at[1] : a.at[0] - b.at[0]))
    .map((e) => e.n);
}
const isText = (n) => n.type === 'TEXT' && n.characters.trim().length > 0;
const isPicture = (n) =>
  Array.isArray(n.fills) && n.fills.some((p) => p.type === 'IMAGE' && p.visible !== false);

const icons = new Map(); // icon component → where it was seen: [frame, x, y, w, h]
const iconIds = new Set();
function readIcons(page) {
  const section = page.children.find((c) => c.getSharedPluginData('lmcap', 'icons'));
  for (const c of section ? section.findAll((n) => n.type === 'COMPONENT') : []) {
    iconIds.add(c.id);
    icons.set(c, JSON.parse(c.getSharedPluginData('lmcap', 'iconAt') || '[]'));
  }
  return section;
}
function iconAt([frame, x, y, w, h]) {
  let best = null;
  let off = 4;
  for (const [comp, places] of icons)
    for (const p of places) {
      if (p[0] !== frame) continue;
      const d = Math.max(
        Math.abs(p[1] + p[3] / 2 - x - w / 2),
        Math.abs(p[2] + p[4] / 2 - y - h / 2),
        Math.abs(Math.max(p[3], p[4]) - Math.max(w, h)) / 4,
      );
      if (d < off) {
        best = comp;
        off = d;
      }
    }
  return best;
}
const mainOf = async (n) => (n.type === 'INSTANCE' ? await n.getMainComponentAsync() : null);

/** The instance that owns a component property, and the property's key. */
function ownerOf(node, field) {
  const key = node.componentPropertyReferences && node.componentPropertyReferences[field];
  if (!key) return null;
  for (let p = node.parent; p; p = p.parent) if (p.type === 'INSTANCE') return { inst: p, key };
  return null;
}
async function setText(t, chars) {
  if (t.characters === chars) return;
  if (t.fontName === figma.mixed) await figma.loadFontAsync(t.getRangeFontName(0, 1));
  else await figma.loadFontAsync(t.fontName);
  const o = ownerOf(t, 'characters');
  if (o) o.inst.setProperties({ [o.key]: chars });
  else t.characters = chars;
}
function setIcon(node, comp) {
  const o = ownerOf(node, 'mainComponent');
  if (o) o.inst.setProperties({ [o.key]: comp.id });
  else node.swapComponent(comp);
}
/** Switches the icon beside a label on or off. */
function showIcon(inst, side, on) {
  const name = `Show ${side} icon`;
  const key = Object.keys(inst.componentProperties || {}).find((k) => k.split('#')[0] === name);
  if (key && inst.componentProperties[key].value !== on) inst.setProperties({ [key]: on });
}
