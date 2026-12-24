export type Region = 'header' | 'nav' | 'footer' | 'aside' | 'main' | 'body';
export interface AnchorFact {
  href: string;
  region: Region;
  cta: boolean;
  /** The link's visible text or aria-label (≤ 60 characters): website data, only ever shown as a label. */
  text?: string;
}
export interface PageSignals {
  password: boolean;
  email: boolean;
  search: boolean;
  product: boolean;
  article: boolean;
  table: boolean;
  forms: number;
  inputs: number;
  prices: number;
  h1: string;
  jsonLd: string[];
}
export interface RouteFacts {
  signals: PageSignals | null;
  navOrder: string[];
}
export interface Edge {
  from: string;
  to: string;
  region: Region;
  cta: boolean;
  n: number;
  /** Label of the control that leads there (click edges). */
  trigger?: string;
  /** CSS path of the control that was clicked (click edges), so capture can find its box. */
  triggerKey?: string;
  kind?: 'link' | 'click' | 'mined' | 'wizard' | 'auth' | 'view';
}
export const ROLES = [
  'home',
  'listing',
  'product',
  'article',
  'pricing',
  'auth',
  'cart',
  'checkout',
  'search',
  'contact',
  'legal',
  'about',
  'docs',
  'dashboard',
  'settings',
  'account',
  'form',
  'error',
  'content',
] as const;
export type Role = (typeof ROLES)[number];
export const SITE_KINDS = ['ecommerce', 'saas', 'marketing', 'content', 'docs', 'app'] as const;
export type SiteKind = (typeof SITE_KINDS)[number];
export interface RouteInfo {
  /** No `<a href>` led to it (found by a click or in the site's route table). */
  hidden?: boolean;
  /** Shortest known path from the start page, as route IDs with the control clicked on each. */
  via?: Array<{ route: string; click?: { key: string; label: string } }> | null;
  id: string;
  canonical: string;
  path: string;
  template: string;
  title: string;
  depth: number;
  httpStatus: number | null;
  signals: PageSignals | null;
  /** How many discovered URLs share this template (kept + sampled-out). */
  templateCount: number;
}
export interface Area {
  id: string;
  name: string;
  routes: string[];
}
/** What a visitor does to get from one step to the next. Comes only from recorded data; never invented. */
export interface FlowAction {
  kind: 'click' | 'link' | 'type' | 'select' | 'open';
  label: string;
}
export interface FlowStep {
  route: string;
  state: string;
  /** The move from this step to the next one. */
  action?: FlowAction;
}
export interface Flow {
  id: string;
  name: string;
  steps: FlowStep[];
}
