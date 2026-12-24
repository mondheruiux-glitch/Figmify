// lmcap inspector: counts layer types under each node. `lmcap figma-script inspect` injects a JSON array of node IDs.
const IDS = __IDS__;
const out = [];
for (const id of IDS) {
  const node = await figma.getNodeByIdAsync(id);
  if (!node) {
    out.push({ id, missing: true });
    continue;
  }
  const counts = { FRAME: 0, TEXT: 0, RECTANGLE: 0, VECTOR: 0, GROUP: 0, INSTANCE: 0, OTHER: 0 };
  let total = 0;
  let imageFills = 0;
  let autoLayout = 0;
  const all = 'findAll' in node ? node.findAll(() => true) : [];
  for (const n of all) {
    total++;
    counts[n.type in counts ? n.type : 'OTHER']++;
    if ('fills' in n && Array.isArray(n.fills) && n.fills.some((f) => f.type === 'IMAGE')) imageFills++;
    if ('layoutMode' in n && n.layoutMode !== 'NONE') autoLayout++;
  }
  let emptyBlocks = 0;
  let hiddenText = 0;
  const rootW = node.width ?? 0;
  const visible = (n) => {
    let op = 1;
    for (let a = n; a && a !== node.parent; a = a.parent) {
      if ('visible' in a && a.visible === false) return 0;
      if ('opacity' in a) op *= a.opacity;
    }
    return op;
  };
  // Real content: text, or something with an image fill. A frame with this on top of it is a background, not a gap.
  const content = all.filter(
    (n) =>
      (n.type === 'TEXT' && n.characters.trim()) ||
      ('fills' in n &&
        Array.isArray(n.fills) &&
        n.fills.some((f) => f.type === 'IMAGE' && f.visible !== false)),
  );
  const decorative = (n) =>
    ('fills' in n &&
      Array.isArray(n.fills) &&
      n.fills.some((f) => f.visible !== false && (f.type === 'IMAGE' || f.type.startsWith('GRADIENT')))) ||
    ('effects' in n && n.effects.some((e) => e.visible !== false && /BLUR/.test(e.type))) ||
    visible(n) < 0.3;
  const hasContentOver = (n) => {
    const box = n.absoluteBoundingBox;
    if (!box) return false;
    let found = 0;
    for (const c of content) {
      const cb = c.absoluteBoundingBox;
      if (!cb || c === n) continue;
      const cx = cb.x + cb.width / 2;
      const cy = cb.y + cb.height / 2;
      if (cx >= box.x && cx <= box.x + box.width && cy >= box.y && cy <= box.y + box.height && ++found >= 3)
        return true;
    }
    return false;
  };
  for (const n of all) {
    if (
      n.type === 'FRAME' &&
      n.children.length === 0 &&
      n.height >= 200 &&
      n.width >= rootW * 0.5 &&
      !decorative(n) &&
      !hasContentOver(n)
    )
      emptyBlocks++;
    if (n.type === 'TEXT' && visible(n) < 0.1) hiddenText++;
  }
  out.push({
    id,
    name: node.name.slice(0, 60),
    w: Math.round(node.width ?? 0),
    h: Math.round(node.height ?? 0),
    total,
    counts,
    imageFills,
    autoLayout,
    emptyBlocks,
    hiddenText,
    rasterOnly: total <= 3 && imageFills >= 1,
  });
}
return out;
