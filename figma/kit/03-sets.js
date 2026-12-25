// ---- the component sets
const LEVELS = ['Atoms', 'Molecules', 'Organisms'];
const outside = (n) => {
  for (let p = n.parent; p; p = p.parent) if (p.id === page.id) return false;
  return true;
};
/** How many instances on the screens use one of these components. */
async function usedOnScreens(list) {
  let n = 0;
  for (const c of list) n += (await c.getInstancesAsync()).filter(outside).length;
  return n;
}
const inside = (n) => (n.type === 'COMPONENT_SET' ? n.children : [n]);

const sections = new Map();
for (const s of page.children.filter((c) => c.type === 'SECTION')) {
  const level = get(s, 'kitLevel');
  if (level) sections.set(level, s);
}
// Sections of an earlier lmcap version hold copies of screen layers. They go, unless a screen uses them.
const old = page.children.filter((c) => c.type === 'SECTION' && get(c, 'kitSection'));
const mine = [...sections.values()];
const going = DATA.rebuild ? [...old, ...mine] : old;
const inUse = new Map();
for (const s of going) inUse.set(s, await usedOnScreens(s.findAll((n) => n.type === 'COMPONENT')));
if (DATA.rebuild && !DATA.force) {
  const refused = [...inUse.values()].reduce((a, b) => a + b, 0);
  if (refused) return { refused, sections: {}, sets: 0, variants: 0, missing: [], ...report };
}
for (const [s, n] of inUse)
  if (n && !DATA.force) report.kept++;
  else {
    s.remove();
    report.removed++;
    if (get(s, 'kitLevel')) sections.delete(get(s, 'kitLevel'));
  }
for (const [i, level] of LEVELS.entries()) {
  let s = sections.get(level);
  if (!s) {
    s = figma.createSection();
    page.appendChild(s);
    put(s, 'kitLevel', level);
    sections.set(level, s);
  }
  s.name = `0${i + 3} · ${level}`;
  s.fills = [{ type: 'SOLID', color: rgb('#f3f4f6') }];
}

// Sets leave their boards first: the boards are drawn again every time.
const have = new Map();
for (const s of sections.values()) {
  for (const n of s.findAll(
    (x) => (x.type === 'COMPONENT' || x.type === 'COMPONENT_SET') && !!get(x, 'kitSet'),
  )) {
    s.appendChild(n);
    have.set(get(n, 'kitSet'), n);
  }
  for (const c of [...s.children]) if (get(c, 'kitBoard')) c.remove();
}

/** The property of a set with this name and type; made when it is new. */
function propertyOf(owner, name, type, value) {
  const defs = owner.componentPropertyDefinitions || {};
  const key = Object.keys(defs).find((k) => k.split('#')[0] === name && defs[k].type === type);
  if (!key) return owner.addComponentProperty(name, type, value);
  if (defs[key].defaultValue !== value)
    return owner.editComponentProperty(key, { defaultValue: value }) || key;
  return key;
}
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);

async function buildSet(def) {
  const section = sections.get(def.level);
  const before = have.get(def.key);
  const known = new Map((before ? inside(before) : []).map((c) => [get(c, 'kitVariant').split('|')[1], c]));
  const list = [];
  const props = [];
  for (const v of def.variants) {
    let c = known.get(v.key);
    if (c && get(c, 'kitSpec') === v.hash) list.push(c);
    else {
      const spares = report.placeholders;
      if (c) report.updated++;
      else {
        c = figma.createComponent();
        section.appendChild(c);
        report.created++;
      }
      const wired = [];
      await fillFrame(c, v.part, wired);
      setSize(c, v.part);
      c.minWidth = v.part.min || null;
      c.maxWidth = v.part.max || null;
      fitRings(c);
      props.push(...wired);
      put(c, 'kitVariant', `${def.key}|${v.key}`);
      put(c, 'kitSpec', report.placeholders > spares ? '' : v.hash);
      list.push(c);
    }
    c.name = v.key;
    known.delete(v.key);
    comps.set(`${def.key}|${v.key}`, c);
  }
  let node = before;
  if (list.length > 1 && !(node && node.type === 'COMPONENT_SET'))
    node = figma.combineAsVariants(list, section);
  else if (list.length > 1) for (const c of list) if (c.parent !== node) node.appendChild(c);
  if (!node) node = list[0];
  // What the site no longer has goes, unless a screen still uses it.
  for (const c of known.values()) {
    if (c === node) continue;
    if (await usedOnScreens([c])) report.kept++;
    else {
      c.remove();
      report.removed++;
    }
  }
  node.name = def.name;
  if (before && before !== node) put(before, 'kitSet', '');
  put(node, 'kitSet', def.key);
  node.description = `${def.doc.purpose}\n\nUse: ${def.doc.use}\nAvoid: ${def.doc.avoid}\nBehavior: ${def.doc.behavior}`;
  for (const { name, node: layer, part } of props) {
    if (part.p === 'text')
      layer.componentPropertyReferences = { characters: propertyOf(node, name, 'TEXT', part.s) };
    else if (part.p === 'icon') {
      const main = await mainOf(layer);
      const refs = { mainComponent: propertyOf(node, name, 'INSTANCE_SWAP', main.id) };
      if (name !== 'Icon') refs.visible = propertyOf(node, `Show ${lower(name)}`, 'BOOLEAN', !part.off);
      layer.componentPropertyReferences = refs;
    }
  }
  return node;
}

const nodes = new Map();
for (const def of SETS) {
  nodes.set(def.key, await buildSet(def));
  have.delete(def.key);
}
// Sets the site no longer has.
const left = [];
for (const n of have.values()) {
  if (await usedOnScreens(inside(n))) {
    report.kept++;
    left.push(n);
  } else {
    n.remove();
    report.removed++;
  }
}
