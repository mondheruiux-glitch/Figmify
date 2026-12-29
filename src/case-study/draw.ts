/**
 * The few shapes a case study page is made of. `src/figma/data/case-study.ts` builds the page from them and
 * `figma/casestudy.js` draws them with Auto Layout. All sizes and colours are decided here, none in the script.
 */
export type Size = number | 'fill' | 'hug';
/** Where a text leads: a part of this page (`at`), a layer of the file, or a web address. */
export type To = { at: string } | { node: string } | { url: string };

export interface Box {
  k: 'box';
  name: string;
  dir: 'V' | 'H' | 'W';
  w: Size;
  h?: number;
  gap?: number;
  /** top, right, bottom, left */
  pad?: [number, number, number, number];
  fill?: string;
  stroke?: string;
  dash?: boolean;
  radius?: number;
  center?: boolean;
  /** centred along its own direction too */
  middle?: boolean;
  /** the name other texts lead to */
  id?: string;
  /** the cards in it are as tall as the tallest one */
  even?: boolean;
  /** a place for a picture of the user */
  slot?: boolean;
  kids: Node[];
}
export interface Text {
  k: 'text';
  s: string;
  /** a key of `styles` */
  st: string;
  c: string;
  w: Size;
  center?: boolean;
  to?: To;
  /** looks like a button, so the link needs no line under it */
  plain?: boolean;
}
export interface Picture {
  k: 'shot';
  name: string;
  node: string;
  w: number;
  h: number;
  radius: number;
}
export type Node = Box | Text | Picture;

export interface TextStyle {
  font: 'head' | 'text';
  bold: boolean;
  size: number;
  /** line height in percent */
  lh: number;
}
