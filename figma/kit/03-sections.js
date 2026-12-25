// ---- the Components page: one Section per category, stacked
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
const sections = new Map();
for (const c of page.children) {
  const k = c.getSharedPluginData(TAG, 'kitSection');
  if (k) sections.set(k, c);
}
// The page section of a set: "02 · Buttons & Actions" for runs with the catalog, else the old category.
const catOf = (set) => set.page || set.category;
function sectionFor(category) {
  let s = sections.get(category);
  if (!s) {
    s = figma.createSection();
    s.name = category;
    s.setSharedPluginData(TAG, 'kitSection', category);
    s.fills = solid({ r: 0.965, g: 0.966, b: 0.972 });
    page.appendChild(s);
    sections.set(category, s);
  }
  return s;
}
// ---- --rebuild: remove the Sections lmcap made for the kit. Refuses when screens use the components (they would detach).
let removedSections = 0;
if (DATA.rebuild && sections.size) {
  const inKit = new Set();
  for (const s of sections.values())
    for (const c of s.findAll((x) => x.type === 'COMPONENT')) inKit.add(c.id);
  let used = 0;
  if (!DATA.force) {
    for (const pg of figma.root.children) {
      if (pg.id === page.id) continue;
      await pg.loadAsync();
      for (const i of pg.findAllWithCriteria({ types: ['INSTANCE'] })) {
        const m = await i.getMainComponentAsync();
        if (m && inKit.has(m.id)) used++;
      }
    }
    if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
  }
  if (used) return { refused: used, sections: {}, sets: 0, variants: 0, states: 0, labels: 0, missing: [] };
  for (const s of [...sections.values()]) {
    s.remove();
    removedSections++;
  }
  sections.clear();
}
const haveComp = new Map();
const haveSet = new Map();
for (const s of sections.values()) {
  for (const c of s.findAll((x) => x.type === 'COMPONENT')) {
    const k = c.getSharedPluginData(TAG, 'kitVariant');
    if (k) haveComp.set(k, c);
  }
  for (const c of s.findAll((x) => x.type === 'COMPONENT_SET')) {
    const k = c.getSharedPluginData(TAG, 'kitSet');
    if (k) haveSet.set(k, c);
  }
}

// ---- variable-bound colours
const variables = new Map();
/** The role of a colour for this use ("text", "fill", "stroke"), otherwise the plain colour. */
async function variableFor(h, use) {
  const id = DATA.colorVars[`${use}|${h}`] || DATA.colorVars[h];
  if (!id) return null;
  if (!variables.has(id)) variables.set(id, await figma.variables.getVariableByIdAsync(id));
  return variables.get(id);
}
async function paintFor(h, use) {
  let p = { type: 'SOLID', color: rgb(h), opacity: 1 };
  const v = await variableFor(h, use);
  if (v) {
    p = figma.variables.setBoundVariableForPaint(p, 'color', v);
    p = { ...p, opacity: 1 }; // binding resets opacity; keep it explicit
  }
  return p;
}
const firstSolid = (fills) =>
  Array.isArray(fills) ? fills.findIndex((p) => p.type === 'SOLID' && p.visible !== false) : -1;
