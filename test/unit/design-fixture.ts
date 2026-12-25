import { type mockFigma, type N } from './figma-mock.js';

export function buildFrame(figma: ReturnType<typeof mockFigma>) {
  const page = figma.createPage();
  const frame = figma.createFrame();
  frame.name = 'Page';
  frame.resize(400, 300);
  page.appendChild(frame);
  return { frame, ...populateFrame(figma, frame) };
}

/** A container (white fills, pill radius, shadow, gap 8, padding 24) holding a button with 14/20 text. */
export function populateFrame(figma: ReturnType<typeof mockFigma>, frame: N) {
  const solid = (r: number, g: number, b: number, opacity = 1) => ({
    type: 'SOLID',
    color: { r, g, b },
    opacity,
  });
  const box = figma.createFrame();
  box.name = 'Container';
  box.layoutMode = 'VERTICAL';
  box.itemSpacing = 8;
  box.paddingTop = box.paddingRight = box.paddingBottom = box.paddingLeft = 24;
  box.fills = [solid(1, 1, 1), solid(1, 1, 1, 0.05)];
  box.cornerRadius = 33554400;
  box.effects = [
    {
      type: 'DROP_SHADOW',
      color: { r: 0, g: 0, b: 0, a: 0.1 },
      offset: { x: 0, y: 4 },
      radius: 12,
      spread: 0,
    },
  ];
  frame.appendChild(box);
  const button = figma.createFrame();
  button.name = 'Button';
  button.fills = [solid(0, 198 / 255, 133 / 255)];
  box.appendChild(button);
  const text = figma.createText();
  text.fontName = { family: 'Inter', style: 'Regular' };
  text.characters = 'Buy';
  text.fontSize = 14;
  text.lineHeight = { unit: 'PIXELS', value: 20 };
  text.letterSpacing = { unit: 'PIXELS', value: 0 };
  text.fills = [solid(1, 1, 1)];
  button.appendChild(text);
  return { box, button, text: text as N };
}
