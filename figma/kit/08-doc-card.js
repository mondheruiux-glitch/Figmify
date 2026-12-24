// The documentation card next to each component: a name, then eight labelled fields. Drawn plain when the template
// page has no 'doc card' piece; a template piece with the same layer names is used when it has one.
const DOC_FIELDS = [
  ['Purpose', 'purpose'],
  ['Anatomy', 'anatomy'],
  ['Properties', 'properties'],
  ['States', 'states'],
  ['Behavior', 'behavior'],
  ['Usage', 'usage'],
  ['Accessibility', 'accessibility'],
  ['Developer notes', 'dev'],
];
async function plainDocCard() {
  const card = figma.createFrame();
  card.name = 'doc card';
  card.layoutMode = 'VERTICAL';
  card.itemSpacing = 10;
  card.paddingTop = card.paddingBottom = card.paddingLeft = card.paddingRight = 16;
  card.fills = solid({ r: 1, g: 1, b: 1 });
  card.strokes = solid({ r: 0.9, g: 0.91, b: 0.92 });
  card.strokeWeight = 1;
  card.cornerRadius = 12;
  card.resize(360, 100);
  card.counterAxisSizingMode = 'FIXED';
  card.primaryAxisSizingMode = 'AUTO';
  const text = (parent, name, chars, size, font, color) => {
    const t = figma.createText();
    t.name = name;
    t.fontName = font;
    t.fontSize = size;
    t.characters = chars;
    t.fills = solid(color);
    parent.appendChild(t);
    t.layoutSizingHorizontal = 'FILL';
    return t;
  };
  text(card, 'Name', 'Component', 16, BOLD, INK);
  for (const [label] of DOC_FIELDS) {
    const f = figma.createFrame();
    f.name = label;
    f.fills = [];
    f.layoutMode = 'VERTICAL';
    f.itemSpacing = 2;
    f.primaryAxisSizingMode = 'AUTO';
    card.appendChild(f);
    f.layoutSizingHorizontal = 'FILL';
    text(f, 'Key', label, 11, BOLD, MUTED);
    text(f, 'Value', '-', 12, REG, INK);
  }
  return card;
}
if (DATA.kit.sets.some((x) => x.doc)) {
  pieceNodes['doc card'] = P['doc card'] ? await tplNode(P['doc card']) : null;
  if (!pieceNodes['doc card']) {
    pieceNodes['doc card'] = await plainDocCard();
    plainMade.push(pieceNodes['doc card']);
  }
}
const put = async (parent, name, texts) => {
  const n = pieceNodes[name].clone();
  parent.appendChild(n);
  n.setSharedPluginData(TAG, 'kitCaption', DATA.runId);
  for (const [layer, chars] of Object.entries(texts || {})) {
    const t = n.findOne((x) => x.type === 'TEXT' && x.name === layer);
    if (!t) throw new Error(`LMC-TPL-002 piece ${name} has no text layer ${layer}`);
    const f = t.fontName === figma.mixed ? t.getRangeFontName(0, 1) : t.fontName;
    await figma.loadFontAsync(f);
    t.characters = chars;
  }
  return n;
};
