import type { KitSet } from './kit-types.js';

/** Atomic levels of the Components page: where each kit set is shown. */
export const LEVELS = [
  ['Atoms', 'The smallest parts: buttons, links, badges and form fields.'],
  ['Molecules', 'Small groups of parts that work together: navigation items and tabs.'],
  ['Organisms', 'Complete sections built from molecules: navigation bar, cards and footer.'],
] as const;
export type Level = (typeof LEVELS)[number][0];

export function levelOf(set: Pick<KitSet, 'key' | 'category'>): Level {
  if (set.key === 'navbar') return 'Organisms';
  if (set.key === 'nav-item' || set.category === 'Tabs') return 'Molecules';
  if (set.category === 'Cards' || set.category === 'Footer') return 'Organisms';
  return 'Atoms';
}
