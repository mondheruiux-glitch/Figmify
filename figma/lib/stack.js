// The Sections of the Components page, one below another in the order of their numbers.
function stackSections(page) {
  const LEVELS = ['Atoms', 'Molecules', 'Organisms'];
  const rankOf = (c) => {
    if (c.getSharedPluginData('lmcap', 'foundations')) return 1;
    if (c.getSharedPluginData('lmcap', 'icons')) return 2;
    const level = c.getSharedPluginData('lmcap', 'kitLevel');
    if (level) return 3 + LEVELS.indexOf(level);
    return c.getSharedPluginData('lmcap', 'components') || c.getSharedPluginData('lmcap', 'kitSection')
      ? 9
      : 0;
  };
  let y = 0;
  for (const c of page.children.filter((n) => rankOf(n)).sort((a, b) => rankOf(a) - rankOf(b))) {
    c.x = 0;
    c.y = y;
    y += c.height + 200;
  }
}
