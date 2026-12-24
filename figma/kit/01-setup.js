// lmcap organize · kit: build UI kit components (navigation, buttons, links, form fields, tabs, badges, cards,
// footer) from the captured layers. Every component is a copy of a real captured layer. Hover, focus, pressed
// and disabled variants copy the Default layer and apply the colours the site's own CSS gives that state.
// Layout follows the iOS UI kit: a category header, a block title per set, then a board with column labels (states),
// row labels, a light and a dark surface band per row, and every variant at the cell Node worked out for it.
// A rerun finds sets and variants by the keys stored on them; --rebuild removes the lmcap-made kit Sections first.
const DATA = __DATA__;
const TAG = 'lmcap';
const INK = { r: 0.07, g: 0.07, b: 0.08 };
const MUTED = { r: 0.42, g: 0.43, b: 0.47 };
const solid = (c) => [{ type: 'SOLID', color: c }];
const REG = { family: 'Inter', style: 'Regular' };
let BOLD = { family: 'Inter', style: 'Semi Bold' };
await figma.loadFontAsync(REG);
try {
  await figma.loadFontAsync(BOLD);
} catch (e) {
  BOLD = REG;
}
const hex = (c) =>
  '#' +
  [c.r, c.g, c.b]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const rgb = (h) => {
  const n = parseInt(h.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
};
const CATEGORIES = ['Navigation', 'Buttons', 'Links', 'Forms', 'Tabs', 'Badges', 'Cards', 'Footer'];
const STATE_ORDER = ['Default', 'Hover', 'Focus', 'Pressed', 'Disabled', 'Current'];
const PAD = 120;
const GAP = 24;
const hot = (n) => !!n.getSharedPluginData(TAG, 'hotspot');
