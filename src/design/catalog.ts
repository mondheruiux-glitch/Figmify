import type { Level, UiKind, UiTraits } from './kit-types.js';

/**
 * The components lmcap knows. Only the ones the site has are built. The words are about the type of component and never
 * describe the site.
 */
export interface CatalogEntry {
  /** The component's name in Figma, e.g. "Card / Media". */
  name: string;
  level: Level;
  /** Order inside the kit: a component can only hold instances of components with a lower rank. */
  rank: number;
  kinds: UiKind[];
  /** Among entries of one kind, the first whose test passes wins. No test: it takes any element of the kind. */
  match?: (t: UiTraits) => boolean;
  purpose: string;
  use: string;
  avoid: string;
  behavior: string;
  /** The states a complete component of this type has. The ones the site does not show are listed, not drawn. */
  states: string[];
}

const PRESS = ['Default', 'Hover', 'Focus', 'Pressed', 'Disabled'];
const FIELD = ['Default', 'Hover', 'Focus', 'Filled', 'Error', 'Disabled'];
const CHOICE = ['Default', 'Hover', 'Focus', 'Disabled'];
const ITEM = ['Default', 'Hover', 'Focus', 'Pressed'];
const STILL = ['Default'];

type Row = [
  name: string,
  rank: number,
  kinds: UiKind[],
  match: ((t: UiTraits) => boolean) | undefined,
  states: string[],
  purpose: string,
  use: string,
  avoid: string,
  behavior: string,
];

const LEVEL_OF = (rank: number): Level => (rank < 20 ? 'Atoms' : rank < 30 ? 'Molecules' : 'Organisms');
const CLICK = 'Activates on click, Enter or Space.';
const FOLLOW = 'Follows its address on click or Enter.';
const CARD = 'The whole card or its action opens the content.';
const PANEL = 'Keeps focus inside while open, closes on Escape and returns focus to what opened it.';

// Order matters inside one kind: the first matching row wins, so the specific rows come before the general one.
// prettier-ignore
const ROWS: Row[] = [
  // ── atoms
  ['Icon button', 10, ['button'], (t) => !!t.iconOnly, PRESS,
    'An action drawn as an icon without a visible label.',
    'For familiar actions such as close, search or play. Give it a name for screen readers.',
    'Do not use it for an action people have to guess; add a label instead.', CLICK],
  ['Button', 10, ['button'], undefined, PRESS,
    'Starts an action. The variant shows how important the action is.',
    'One Primary per view, with quieter variants beside it. Start the label with a verb.',
    'Do not use it to go to another page inside running text; that is a Link.', CLICK],
  ['Menu button', 10, ['menu-toggle'], undefined, PRESS,
    'Opens or closes a menu.',
    'For menus that are not always visible, such as the navigation on a phone.',
    'Do not hide the main navigation behind it when there is room to show it.',
    'Opens and closes its menu and tells screen readers which of the two it is.'],
  ['Link', 10, ['link'], undefined, PRESS,
    'Takes the visitor to another page or place on the page.',
    'For navigation. The words say where it leads.',
    'Do not use "click here", and do not use it for an action that changes something.', FOLLOW],
  ['Input', 10, ['input'], undefined, FIELD,
    'One line of text typed by the visitor.',
    'Always with a visible label; use the placeholder only for an example.',
    'Do not use the placeholder as the label: it disappears while typing.',
    'Takes focus on click or Tab. Shows its error next to the field.'],
  ['Text area', 10, ['textarea'], undefined, FIELD,
    'Several lines of text typed by the visitor.',
    'For messages and descriptions. Make it as high as the answer you expect.',
    'Do not use it for one-line answers.', 'Takes focus on click or Tab; grows or scrolls with the text.'],
  ['Select', 10, ['select'], undefined, FIELD,
    'One choice from a list that opens on demand.',
    'For more than about five choices.',
    'Do not use it for two or three choices; show them as Radio buttons.',
    'Opens on click, Enter or Space; arrow keys move through the choices.'],
  ['Checkbox', 10, ['checkbox'], undefined, CHOICE,
    'Turns one option on or off, or picks several from a list.',
    'For choices that do not exclude each other. Its label is part of the target.',
    'Do not use it for a setting that takes effect at once; that is a Switch.', 'Toggles on click or Space.'],
  ['Radio', 10, ['radio'], undefined, CHOICE,
    'Picks exactly one option from a short list.',
    'For two to five choices that exclude each other, all visible.',
    'Do not show one alone.', 'Selects on click; arrow keys move between the options.'],
  ['Switch', 10, ['switch'], undefined, CHOICE,
    'Turns a setting on or off at once.',
    'For settings that take effect without a save button.',
    'Do not use it in a form that is submitted; that is a Checkbox.', 'Toggles on click, Enter or Space.'],
  ['Tag', 10, ['tag'], undefined, ITEM,
    'A small label that classifies content and can be used to filter.',
    'For topics and categories.', 'Do not use it for a status; that is a Badge.',
    'Selects or removes itself on click.'],
  ['Badge', 10, ['badge'], undefined, STILL,
    'A small label that states a status or a count.',
    'One or two words.', 'Do not rely on its colour alone: the words carry the meaning.',
    'Static; it does not take focus.'],
  ['Avatar', 10, ['avatar'], undefined, STILL,
    'A picture or set of initials for a person or account.',
    'Beside names, comments and account menus.', 'Do not use it for products or places.',
    'Static; may open a profile menu.'],
  ['Divider', 10, ['divider'], undefined, STILL,
    'A thin line between groups of content.', 'Where space alone does not separate the groups.',
    'Do not draw one between every two items.', 'Static; screen readers skip it.'],
  ['Progress', 10, ['progress'], undefined, STILL,
    'Shows how far a task has come.', 'For tasks with a known length, such as uploads and steps.',
    'Do not use it when the length is not known.', 'Fills as the task advances and tells screen readers its value.'],
  // ── molecules
  ['Page number', 20, ['nav-item'], (t) => !!t.inPages, ITEM,
    'One page in a pagination.', 'Show the first, the last and the ones around the current page.',
    'Do not mark the current page with colour alone.', FOLLOW],
  ['Nav item', 20, ['nav-item'], undefined, ITEM,
    'One link inside a navigation bar or list.', 'Keep the label to one or two words. Mark the current page.',
    'Do not mark the current page with colour alone.', FOLLOW],
  ['Tab', 20, ['tab'], undefined, ITEM,
    'Switches between views of the same content.', 'For two to six views of equal weight.',
    'Do not use tabs to go to other pages.', 'Selects on click; arrow keys move between tabs.'],
  ['Menu item', 20, ['menu-item'], undefined, ITEM,
    'One choice inside a menu.', 'Start with a verb for actions, with a noun for places.',
    'Do not put two actions in one item.', 'Arrow keys move between items; Enter chooses one.'],
  ['Form field', 21, ['field'], undefined, FIELD,
    'A field with its label and help text.', 'Label above the field, help or error below it.',
    'Do not leave out the label.', 'A click on the label moves focus to the field.'],
  ['Search', 21, ['search'], undefined, STILL,
    'Finds content by words.', 'At the same place on every page.', 'Do not hide it behind several clicks.',
    'Submits on Enter or with its button.'],
  ['Breadcrumb', 21, ['breadcrumb'], undefined, STILL,
    'Shows where the page sits in the site.', 'On pages more than two levels deep.',
    'Do not use it as the only navigation.', 'Each earlier level is a link; the last one is the current page.'],
  ['Pagination', 21, ['pagination'], undefined, STILL,
    'Moves through a long list in pages.', 'When a list is too long for one page.',
    'Do not use it for a handful of items.', 'Numbers and arrows load another page; the current one is marked.'],
  ['Alert', 21, ['alert'], undefined, STILL,
    'A message about the state of the page or an action, in place.',
    'For information, success, warnings and errors that stay on the page.',
    'Do not use one for every small success.', 'Is read out by screen readers when it appears.'],
  ['Stat', 21, ['stat'], undefined, STILL,
    'A large figure with a short label.', 'For a few key numbers.', 'Do not show a number without saying what it counts.',
    'Static.'],
  ['Tooltip', 21, ['tooltip'], undefined, STILL,
    'A small note that explains a control.', 'For short hints.', 'Do not put anything there that people must read.',
    'Appears on hover and focus; Escape closes it.'],
  ['Skeleton', 21, ['skeleton'], undefined, STILL,
    'Grey shapes that stand in for content while it loads.', 'Where the final layout is known.',
    'Do not show it for waits under a second.', 'Stays until the content arrives.'],
  // ── organisms
  ['Card / Product', 30, ['card'], (t) => !!t.hasPrice, STILL,
    'Shows one item for sale with its price.', 'In rows of items people compare.',
    'Do not put more than one main action on it.', CARD],
  ['Card / Profile', 30, ['card'], (t) => !!t.hasAvatar, STILL,
    'Shows a person with a photo and short details.', 'For teams, authors and members.',
    'Do not use it without the name of the person.', CARD],
  ['Card / Statistic', 30, ['card'], (t) => !!t.hasNumber, STILL,
    'Presents a figure with its label.', 'For key numbers side by side.',
    'Do not use more than about four in a row.', 'Static; may link to the detail.'],
  ['Card / Media', 30, ['card'], (t) => !!t.hasImage, STILL,
    'A card led by a picture, with a short caption.', 'When the picture carries the content.',
    'Do not write text on the picture without enough contrast.', CARD],
  ['Card / Feature', 30, ['card'], (t) => !!t.hasIcon, STILL,
    'Explains one feature with an icon, a title and text.', 'In rows of three or four of equal weight.',
    'Do not mix it with cards that open something.', 'Usually static.'],
  ['Card', 30, ['card'], undefined, STILL,
    'A bordered or filled box that groups a title and text.', 'For articles, plans and summaries.',
    'Do not put a card inside a card.', CARD],
  ['Menu', 30, ['menu'], undefined, STILL,
    'A list of actions or links that opens from a button.', 'For three to ten related choices.',
    'Do not nest menus more than one level.', 'Opens on click; arrow keys move; Escape closes it.'],
  ['Accordion', 30, ['accordion'], undefined, STILL,
    'A row that shows or hides a block of content.', 'For long content people read in parts, such as questions.',
    'Do not hide content everyone needs.', 'Toggles on click, Enter or Space.'],
  ['Card row', 31, ['card-row'], undefined, STILL,
    'Several cards side by side.', 'For items of the same kind.', 'Do not mix kinds of cards in one row.',
    'Wraps or scrolls on small screens.'],
  ['List', 31, ['list'], undefined, STILL,
    'Several related items one below another.', 'For three or more items of the same kind.',
    'Do not mix kinds of items.', 'Items may link.'],
  ['Table', 31, ['table'], undefined, STILL,
    'Shows records in rows and columns.', 'For data people compare across columns.',
    'Do not use a table for layout.', 'The header stays visible while the rows scroll.'],
  ['Empty state', 31, ['empty'], undefined, STILL,
    'Tells the visitor that there is nothing to show yet, and what to do.', 'For empty lists and searches.',
    'Do not leave the page blank.', 'Static; offers one action.'],
  ['Form', 32, ['form'], undefined, STILL,
    'Fields and a button that are sent together.', 'Ask only for what is needed; one column.',
    'Do not clear the fields when something is wrong.', 'Submits with its button or Enter; errors show next to the fields.'],
  ['Player', 32, ['player'], undefined, STILL,
    'Plays video or sound with its controls.', 'Always with visible controls and captions.',
    'Do not start sound without being asked.', 'Space plays and pauses; every control works with the keyboard.'],
  ['Hero', 33, ['hero'], undefined, STILL,
    'The opening block of a page: what it offers and the first step.', 'Once per page, with one main action.',
    'Do not fill it with equal choices.', 'Static.'],
  ['Sidebar', 33, ['sidebar'], undefined, STILL,
    'A column of links beside the content.', 'For sections with many pages.', 'Do not repeat the header in it.',
    'Highlights the current page.'],
  ['Header', 33, ['navbar'], undefined, STILL,
    'The top bar with the brand, main links and key actions.', 'Once per page, at the top.',
    'Do not change its order between pages.', 'Stays or scrolls away; becomes a menu on small screens.'],
  ['Footer', 33, ['footer'], undefined, STILL,
    'The closing block with secondary links and legal text.', 'Once per page, at the bottom.',
    'Do not put the only way to a page there.', FOLLOW],
  ['Popover', 34, ['popover'], undefined, STILL,
    'A small panel attached to what opened it.', 'For extra detail or a few controls.',
    'Do not open one from another.', 'Closes on Escape or a click outside.'],
  ['Drawer', 34, ['drawer'], undefined, STILL,
    'A panel that slides in from an edge of the screen.', 'For filters, menus and details that keep the page in view.',
    'Do not use it for a short question; that is a Dialog.', PANEL],
  ['Dialog', 34, ['dialog'], undefined, STILL,
    'A window over the page that needs an answer first.', 'For short tasks and decisions.',
    'Do not use it for information that can stand on the page.', PANEL],
];

export const CATALOG: CatalogEntry[] = ROWS.map(
  ([name, rank, kinds, match, states, purpose, use, avoid, behavior]) => ({
    name,
    level: LEVEL_OF(rank),
    rank,
    kinds,
    ...(match ? { match } : {}),
    states,
    purpose,
    use,
    avoid,
    behavior,
  }),
);

/** The component an element is one of. Every kind has a row without a test, so there always is one. */
export const entryFor = (kind: UiKind, traits: UiTraits): CatalogEntry =>
  CATALOG.find((c) => c.kinds.includes(kind) && (!c.match || c.match(traits)))!;

export const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
