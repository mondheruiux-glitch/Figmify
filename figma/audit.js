// Read-only check of the finished file. It changes nothing: it returns counts, and the ids of a few examples.
// The limits are in `src/figma/audit.ts`. DATA.scope is `file` (the pages lmcap draws) or `screens` (some captured frames).
const DATA = __DATA__;
const TAG = 'lmcap';
const EXAMPLES = 3;
const at = {};
const bad = (key, node) => {
  const list = at[key] || (at[key] = []);
  if (node && list.length < EXAMPLES && !list.includes(node.id)) list.push(node.id);
  return 1;
};
const has = (n, k) => k in n;
const shown = (n) => n.visible !== false;
const isFilled = (n, type) =>
  has(n, 'fills') && Array.isArray(n.fills) && n.fills.some((p) => p.type === type && p.visible !== false);
const hasText = (n) => n.type === 'TEXT' && n.characters.trim().length > 0;
// Figma's own default names, and HTML tag names. A tag is lower case; `Header` is a good name.
const DEFAULT_NAME =
  /^(frame|group|rectangle|vector|ellipse|line|polygon|star|union|subtract|intersect|exclude|boolean|image|component|section|text)\s*\d+$/i;
const HTML_TAG =
  /^(a|article|aside|button|div|figure|footer|form|h[1-6]|header|i|img|input|label|li|main|nav|ol|p|section|select|span|svg|path|table|ul)\d*$/;
const DRAWN = new Set(['VECTOR', 'BOOLEAN_OPERATION', 'ELLIPSE', 'RECTANGLE', 'LINE', 'POLYGON', 'STAR']);

const pages = new Map();
async function open(id) {
  if (!pages.has(id)) {
    const p = await figma.getNodeByIdAsync(id);
    if (p) await p.loadAsync();
    pages.set(id, p);
  }
  return pages.get(id);
}

// ---------------------------------------------------------------- shared measurements
const targets = new Map();
async function exists(id) {
  if (!targets.has(id)) targets.set(id, !!(id && (await figma.getNodeByIdAsync(id))));
  return targets.get(id);
}
/** Text links and prototype links that lead to a layer: how many, how many lead nowhere. */
const links = { total: 0, dead: 0 };
const linked = new Set();
async function checkLinks(n) {
  const to = [];
  const h = n.type === 'TEXT' ? n.hyperlink : null;
  if (h && h.type === 'NODE') to.push(h.value);
  for (const r of n.reactions || [])
    for (const a of r.actions || []) if (a.type === 'NODE' && a.destinationId) to.push(a.destinationId);
  for (const id of to) {
    links.total++;
    if (await exists(id)) linked.add(id);
    else links.dead += bad('links', n);
  }
}
/** Neighbours that cover each other in part. One inside the other is a background, which is fine. */
let overlaps = 0;
function checkOverlaps(parent) {
  const boxes = parent.children.filter(
    (c) => shown(c) && /^(FRAME|SECTION|COMPONENT|COMPONENT_SET|INSTANCE|TEXT)$/.test(c.type),
  );
  const holds = (a, b) =>
    a.x <= b.x + 1 &&
    a.y <= b.y + 1 &&
    a.x + a.width >= b.x + b.width - 1 &&
    a.y + a.height >= b.y + b.height - 1;
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const apart =
        a.x + a.width <= b.x + 1 ||
        b.x + b.width <= a.x + 1 ||
        a.y + a.height <= b.y + 1 ||
        b.y + b.height <= a.y + 1;
      if (!apart && holds(a, b) === holds(b, a)) overlaps += bad('overlaps', b);
    }
}
/** [linked to a token, all] for solid colours, text, spacing and corner radius. */
const tokens = () => ({ colors: [0, 0], text: [0, 0], spacing: [0, 0], radius: [0, 0] });
function checkTokens(n, count, key) {
  const add = (kind, ok) => {
    count[kind][1]++;
    if (ok) count[kind][0]++;
    else bad(`${key}.${kind}`, n);
  };
  const bound = (f) => !!(n.boundVariables && n.boundVariables[f]);
  for (const prop of ['fills', 'strokes'])
    if (has(n, prop) && Array.isArray(n[prop]))
      for (const p of n[prop])
        if (p.type === 'SOLID' && p.visible !== false)
          add('colors', !!(p.boundVariables && p.boundVariables.color));
  if (hasText(n)) add('text', !!n.textStyleId && n.textStyleId !== figma.mixed);
  if (has(n, 'layoutMode') && n.layoutMode && n.layoutMode !== 'NONE')
    for (const f of ['itemSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']) {
      if (f === 'itemSpacing' && (n.primaryAxisAlignItems === 'SPACE_BETWEEN' || n.children.length < 2))
        continue;
      if (typeof n[f] === 'number' && n[f] > 0) add('spacing', bound(f));
    }
  if (has(n, 'cornerRadius') && typeof n.cornerRadius === 'number' && n.cornerRadius > 0)
    add('radius', bound('topLeftRadius'));
}

// ---------------------------------------------------------------- the pages lmcap draws
async function checkPages() {
  const missing = [];
  const empty = [];
  for (const def of DATA.pages) {
    const page = await open(def.id);
    if (!page) {
      missing.push(def.key);
      continue;
    }
    if (def.screens) continue; // checked frame by frame
    // An earlier case study with changes by hand is kept for its owner: its links may be old.
    const yours = page.children.filter((n) => n.getSharedPluginData(TAG, 'yours'));
    const all = page.children
      .filter((n) => !yours.includes(n))
      .flatMap((n) => [n, ...(has(n, 'findAll') ? n.findAll(() => true) : [])]);
    if (!all.some((n) => hasText(n) && shown(n))) {
      empty.push(def.key);
      bad('empty', page);
    }
    checkOverlaps(page);
    for (const s of page.children) if (s.type === 'SECTION') checkOverlaps(s);
    linked.clear();
    for (const n of all) await checkLinks(n);
    if (def.key === 'sitemap') onMap = new Set(linked);
  }
  return { missing, empty };
}
let onMap = new Set();

const lum = (c) => {
  const f = (v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
};
const solidOf = (n) => {
  const p =
    has(n, 'fills') && Array.isArray(n.fills)
      ? n.fills.find(
          (x) => x.type === 'SOLID' && x.visible !== false && (x.opacity === undefined ? 1 : x.opacity) > 0.9,
        )
      : null;
  return p ? p.color : null;
};
/** Text against the nearest colour behind it inside the component; without one the surface is not known. */
function lowContrast(t, comp) {
  const fg = solidOf(t);
  let bg = null;
  for (let p = t.parent; p && !bg; p = p === comp ? null : p.parent) {
    if (isFilled(p, 'IMAGE')) return false;
    bg = solidOf(p);
  }
  if (!fg || !bg) return false;
  const [x, y] = [lum(fg), lum(bg)];
  const size = typeof t.fontSize === 'number' ? t.fontSize : 0;
  const bold = t.fontName !== figma.mixed && /bold|black|heavy/i.test(t.fontName.style);
  const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) < need;
}

/** Sets whose parts are as wide as their words, and sets that fill the room they get up to a limit. */
const SNUG = /^(Button|Link|Tag|Badge|Nav item|Tab|Menu item)( \/|$)/;
const WIDE = /^(Input|Select|Text area|Form field|Card|Header|Footer|Hero|Form)( \/|$)/;
const PROPS = ['Size', 'Variant', 'State'];
/** What a component looks like, without the words in it. */
function lookOf(n) {
  const paint = (list) =>
    Array.isArray(list)
      ? list
          .filter((p) => p.visible !== false)
          .map((p) => (p.color ? [p.color.r, p.color.g, p.color.b].map((v) => v.toFixed(3)).join() : p.type))
          .join()
      : '';
  const own = [n.type, paint(n.fills), paint(n.strokes), n.strokeWeight, n.cornerRadius, n.opacity];
  if (n.type === 'TEXT') own.push(n.fontSize, n.textDecoration);
  else
    own.push(n.layoutMode, n.itemSpacing, n.paddingTop, n.paddingLeft, n.type === 'COMPONENT' ? '' : n.name);
  if (typeof n.height === 'number') own.push(Math.round(n.height));
  return `${own.map(String).join('|')}[${(n.children || []).map(lookOf).join()}]`;
}

async function checkComponents() {
  const out = {
    components: 0,
    sets: 0,
    containers: [0, 0],
    names: 0,
    contrast: 0,
    variants: 0,
    alike: 0,
    properties: 0,
    copies: 0,
    sizing: 0,
    duplicates: 0,
    tokens: tokens(),
  };
  const def = DATA.pages.find((p) => p.key === 'components');
  const page = def && (await open(def.id));
  if (!page) return out;
  const comps = [];
  const names = new Set();
  for (const s of page.children) {
    if (!has(s, 'findAll') || s.getSharedPluginData(TAG, 'icons')) continue; // an icon has no layout to check
    if (s.type === 'COMPONENT') comps.push(s);
    for (const n of s.findAll((x) => x.type === 'COMPONENT' || x.type === 'COMPONENT_SET')) {
      if (n.type === 'COMPONENT') comps.push(n);
      if (n.type === 'COMPONENT_SET' || n.parent.type !== 'COMPONENT_SET') {
        if (names.has(n.name)) out.duplicates += bad('duplicates', n);
        names.add(n.name);
      }
      if (n.type !== 'COMPONENT_SET') continue;
      out.sets++;
      if (n.getSharedPluginData(TAG, 'kitSet')) {
        const names = n.children[0].name.split(', ').map((x) => x.split('=')[0]);
        if (names.join() !== PROPS.filter((p) => names.includes(p)).join())
          out.properties += bad('properties', n);
        // A state may look like Default; two sizes or variants may not look the same.
        const looks = n.children.filter((v) => !/State=(?!Default)/.test(v.name)).map(lookOf);
        if (new Set(looks).size < looks.length) out.alike += bad('alike', n);
      }
      // `Size=Small, State=Hover`: every combination exists once, and at most 30 of them.
      const seen = new Set();
      const values = {};
      for (const v of n.children) {
        const props = v.name.split(',').map((x) => x.trim());
        seen.add([...props].sort().join());
        for (const p of props) {
          const [k, value = ''] = p.split('=');
          (values[k] = values[k] || new Set()).add(value);
        }
      }
      const all = Object.values(values).reduce((a, b) => a * b.size, 1);
      if (seen.size < all || seen.size < n.children.length || n.children.length > 30)
        out.variants += bad('variants', n);
    }
  }
  for (const c of comps) {
    out.components++;
    const set = c.parent.type === 'COMPONENT_SET' ? c.parent : c;
    if (
      (SNUG.test(set.name) && c.layoutSizingHorizontal !== 'HUG') ||
      (WIDE.test(set.name) && !(c.minWidth && c.maxWidth))
    )
      out.sizing += bad('sizing', c);
    for (const n of [c, ...c.findAll(() => true)]) {
      let inside = false; // layers of an instance belong to its own component
      for (let p = n.parent; p && n !== c && p !== c; p = p.parent) if (p.type === 'INSTANCE') inside = true;
      if (inside) continue;
      if (n !== c && n.type === 'FRAME' && n.name !== set.name && names.has(n.name))
        out.copies += bad('copies', n);
      if (n !== c && (DEFAULT_NAME.test(n.name) || HTML_TAG.test(n.name))) out.names += bad('names', n);
      checkTokens(n, out.tokens, 'components');
      if (/^(FRAME|COMPONENT|GROUP)$/.test(n.type) && n.children.some((x) => !DRAWN.has(x.type))) {
        out.containers[1]++;
        if (n.layoutMode && n.layoutMode !== 'NONE') out.containers[0]++;
        else bad('containers', n);
      }
      if (hasText(n) && shown(n) && !/disabled/i.test(c.name) && lowContrast(n, c))
        out.contrast += bad('contrast', n);
    }
  }
  return out;
}

async function checkVariables() {
  const out = { variables: 0, textStyles: 0, fractions: 0, openScopes: 0 };
  const ids = [];
  for (const c of DATA.collections) {
    const col = await figma.variables.getVariableCollectionByIdAsync(c);
    if (col) ids.push(...col.variableIds);
  }
  for (const id of ids) {
    const v = await figma.variables.getVariableByIdAsync(id);
    if (!v) continue;
    out.variables++;
    if (v.scopes.includes('ALL_SCOPES')) out.openScopes++;
    const fraction = Object.values(v.valuesByMode).some((x) => typeof x === 'number' && !Number.isInteger(x));
    if (fraction && !DATA.declared.includes(id)) out.fractions++;
  }
  for (const id of DATA.textStyles) if (await figma.getStyleByIdAsync(id)) out.textStyles++;
  return out;
}

async function checkFile() {
  const p = await checkPages();
  const flows = DATA.pages.find((x) => x.key === 'flows');
  const page = flows && (await open(flows.id));
  const drawn = new Set((page ? page.children : []).map((s) => s.getSharedPluginData(TAG, 'flow')));
  const components = await checkComponents();
  return {
    pages: p,
    mapMissing: DATA.mapped.filter((id) => !onMap.has(id)).length,
    flowsMissing: DATA.flows.filter((id) => !drawn.has(`${DATA.runId}:${id}`)).length,
    components,
    ...(await checkVariables()),
  };
}

// ---------------------------------------------------------------- captured screens
async function checkScreens() {
  const out = { screens: 0, missing: 0, blank: 0, names: 0, tokens: tokens(), instances: [0, 0] };
  for (const id of DATA.pageIds) await open(id);
  const parents = new Set();
  const names = new Set();
  for (const f of DATA.frames) {
    const frame = await figma.getNodeByIdAsync(f.id);
    if (!frame) {
      out.missing++;
      continue;
    }
    out.screens++;
    parents.add(frame.parent);
    if (names.has(frame.name) || !frame.name.startsWith(f.code)) out.names += bad('screenNames', frame);
    names.add(frame.name);
    let text = false;
    let picture = isFilled(frame, 'IMAGE');
    let instances = 0;
    const walk = async (n) => {
      if (n.getSharedPluginData(TAG, 'hotspot')) return checkLinks(n);
      if (hasText(n)) text = true;
      if (isFilled(n, 'IMAGE') || isFilled(n, 'VIDEO')) picture = true;
      if (n.type === 'INSTANCE') {
        const main = await n.getMainComponentAsync();
        if (main && !main.getSharedPluginData(TAG, 'iconSig') && !main.getSharedPluginData(TAG, 'spare'))
          instances++;
      }
      checkTokens(n, out.tokens, 'screens');
      for (const c of n.children || []) await walk(c);
    };
    for (const c of frame.children) await walk(c);
    if (!text && !picture) out.blank += bad('blank', frame);
    out.instances[1] += f.controls;
    out.instances[0] += Math.min(instances, f.controls);
  }
  const around = new Set();
  for (const section of parents) {
    checkOverlaps(section);
    if (section.parent) around.add(section.parent);
    for (const card of section.children.filter((c) => c.getSharedPluginData(TAG, 'spec')))
      for (const t of card.findAll((n) => n.type === 'TEXT')) await checkLinks(t);
  }
  for (const p of around) checkOverlaps(p);
  return out;
}

const result = DATA.scope === 'file' ? await checkFile() : await checkScreens();
return { scope: DATA.scope, ...result, links, overlaps, at };
