/** Animations jump to their end state; layout is untouched. Scrollbars hidden so width == viewport. */
export const FREEZE_CSS = `
*, *::before, *::after {
  animation-delay: 0s !important; animation-duration: 0s !important; animation-iteration-count: 1 !important;
  transition-delay: 0s !important; transition-duration: 0s !important;
  caret-color: transparent !important; scroll-behavior: auto !important;
}
html { scrollbar-width: none !important; }
::-webkit-scrollbar { display: none !important; }
`;

/** One rule per selector so one invalid selector can't void the rest. */
export const hideCss = (selectors: string[]) =>
  selectors.map((s) => `${s} { display: none !important; }`).join('\n');
