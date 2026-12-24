import type { A11yIssue, A11yRule } from './a11y.js';
import type { CatalogEntry } from './catalog.js';
import type { Category, UiStyle } from './kit-types.js';

/** The documentation next to a component. Every field is at most 300 characters. */
export interface DocCard {
  name: string;
  purpose: string;
  anatomy: string;
  properties: string;
  states: string;
  behavior: string;
  usage: string;
  accessibility: string;
  dev: string;
}

export interface DocInput {
  name: string;
  category: Category;
  variants: Array<{ props: Record<string, string> }>;
  uses: number;
  screens: number;
  /** Icon switches the component has: "Leading Icon", "Trailing Icon". */
  bools: string[];
  style?: UiStyle;
  issues: Array<Omit<A11yIssue, 'set'>>;
}

const LIMIT = 300;
const cut = (s: string) => (s.length <= LIMIT ? s : `${s.slice(0, LIMIT - 1).trimEnd()}…`);

const RULE: Record<A11yRule, string> = {
  'text-contrast': 'Text contrast',
  'non-text-contrast': 'Border contrast',
  'focus-visible': 'Focus indicator',
  'target-size': 'Target size',
  'color-only': 'Colour only',
  'no-name': 'No accessible name',
};

/** The layer names the kit gives the copy: see nameLayers in figma/kit.js. */
const anatomyOf = (name: string, category: Category): string => {
  if (category === 'Forms' && !/Checkbox|Radio|Switch/.test(name))
    return 'Field Container › Input Content or Placeholder, Trailing Icon (optional). Label and helper text sit outside the field.';
  if (category === 'Cards') return 'Container › Media (optional), Title, Body.';
  if (category === 'Navigation' && /Header|Bar|Sidebar|Footer/.test(name))
    return 'Container › the links, buttons and logo as captured.';
  if (category === 'Footer') return 'Container › the links and text as captured.';
  return 'Container › Leading Icon (optional), Label, Trailing Icon (optional).';
};

export function docCard(i: DocInput, entry: CatalogEntry): DocCard {
  // properties: each variant property with its values, then the text and icon properties
  const values = new Map<string, string[]>();
  for (const v of i.variants)
    for (const [k, val] of Object.entries(v.props)) {
      const list = values.get(k) ?? [];
      if (!list.includes(val)) list.push(val);
      values.set(k, list);
    }
  const props = [...values].filter(([k]) => k !== 'State').map(([k, vs]) => `${k}: ${vs.join(', ')}`);
  if (values.has('State')) props.push(`State: ${values.get('State')!.join(', ')}`);
  if (['Buttons', 'Links', 'Tabs', 'Badges'].includes(i.category)) props.push('Label (text)');
  for (const b of i.bools) props.push(`${b} (boolean)`);

  const observed = values.get('State') ?? ['Default'];
  const proposed = entry.expectedStates.filter((s) => !observed.includes(s));
  const states = `Observed: ${observed.join(', ')}. ${
    proposed.length ? `Proposed: ${proposed.join(', ')}.` : 'All expected states are present.'
  }`;

  const issues = i.issues;
  const accessibility = issues.length
    ? `${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}. ${issues
        .map((x) => `${RULE[x.rule]} ${x.found}, need ${x.need}${x.suggest ? `, try ${x.suggest}` : ''}.`)
        .join(' ')}`
    : 'No issues in the checks lmcap runs: text contrast, border contrast, focus indicator, target size, colour-only meaning and names.';

  const st = i.style;
  const dev = st
    ? [
        `Height ${st.h} px.`,
        `Padding ${st.padX} px.`,
        `Radius ${st.radius >= 9999 ? 'pill' : `${st.radius} px`}.`,
        `${st.family} ${st.size} px, weight ${st.weight}.`,
        st.bg ? `Fill ${st.bg}.` : '',
        `Text ${st.textColors?.[0] ?? st.fg}.`,
      ]
        .filter(Boolean)
        .join(' ')
    : 'No style was recorded.';

  return {
    name: i.name,
    purpose: cut(entry.purpose),
    anatomy: cut(anatomyOf(i.name, i.category)),
    properties: cut(props.join('. ') + (props.length ? '.' : '')),
    states: cut(states),
    behavior: cut(entry.behavior),
    usage: cut(`${entry.usage} Used ${i.uses} times on ${i.screens} screens.`),
    accessibility: cut(accessibility),
    dev: cut(dev),
  };
}
