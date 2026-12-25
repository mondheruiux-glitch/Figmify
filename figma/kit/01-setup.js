// lmcap organize · kit: builds the component sets of a site from their measured layout. Every component has Auto Layout,
// its colours, text, spacing and corners are linked to the design tokens, and larger ones hold instances of smaller ones.
// A rerun changes a component in place, so instances on the screens keep their component.
const DATA = __DATA__;
// @include fill
// @include stack
const TAG = 'lmcap';
const get = (n, k) => n.getSharedPluginData(TAG, k);
const put = (n, k, v) => n.setSharedPluginData(TAG, k, v);
/** Repeated values are sent once: `{ $: n }` stands for entry n of the table. */
const table = DATA.table;
const open = (v) => {
  if (Array.isArray(v)) return v.map(open);
  if (!v || typeof v !== 'object') return v;
  if ('$' in v) return open(table[v.$]);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, open(x)]));
};
const SETS = open(DATA.sets);
const page = await figma.getNodeByIdAsync(DATA.pageId);
await page.loadAsync();
if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
const iconSection = readIcons(page);

const report = { created: 0, updated: 0, removed: 0, kept: 0, placeholders: 0 };
const missing = [];
const rgb = (hex) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
};
const vars = new Map();
async function variable(id) {
  if (!id) return null;
  if (!vars.has(id)) vars.set(id, await figma.variables.getVariableByIdAsync(id));
  return vars.get(id);
}
/** A colour such as `#0a1a14` or `#0a1a14@40`, linked to its variable for this use. */
async function paint(color, use) {
  const hex = color.slice(0, 7);
  const alpha = color.length > 7 ? Number(color.slice(8)) / 100 : 1;
  const v = await variable(DATA.colors[`${use}|${hex}`] || DATA.colors[hex]);
  const base = { type: 'SOLID', color: rgb(hex) };
  const p = v ? figma.variables.setBoundVariableForPaint(base, 'color', v) : base;
  return alpha < 1 ? { ...p, opacity: alpha } : p;
}
async function bind(n, field, value, ids) {
  n[field] = value;
  const v = await variable(ids[value]);
  if (v) n.setBoundVariable(field, v);
}
