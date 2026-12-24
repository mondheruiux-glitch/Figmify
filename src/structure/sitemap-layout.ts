export interface MapCard {
  code: string;
  title: string;
  path: string;
  badge: string;
  role: string;
  link: string | null;
  nav: boolean;
  size: { w: number; h: number } | null;
  /** How a screen nobody links to is reached ("No link · opened by "See plans"", "Router only", "404"); empty for linked pages. */
  origin: string;
  /** The line to its column: solid for a link, dashed for a click, none for a page only the scripts name. */
  connector: 'solid' | 'dashed' | 'none';
  /** Same-address views of this page (a tab, a grid toggle): listed under the page, not drawn as cards. */
  views: string[];
}
export interface MapInfo {
  path: string;
  title: string;
  code: string;
  templateCount: number;
  inNav: boolean;
  role: string;
  link: string | null;
  size?: { w: number; h: number } | null;
  origin?: string;
  connector?: 'solid' | 'dashed' | 'none';
  views?: string[];
}

const depth = (p: string) => p.split('/').filter(Boolean).length;

/** Home on top, then one column per area; inside a column, cards indent by path depth (at most 3). */
export function sitemapLayout(
  bp: { areas: Array<{ id: string; name: string; routes: string[] }> },
  info: (id: string) => MapInfo,
) {
  const card = (id: string): MapCard => {
    const i = info(id);
    return {
      code: i.code,
      title: i.title,
      path: i.path,
      badge: i.templateCount > 1 ? `×${i.templateCount}` : '',
      role: i.role,
      link: i.link,
      nav: i.inNav,
      size: i.size ?? null,
      origin: i.origin ?? '',
      connector: i.connector ?? 'solid',
      views: i.views ?? [],
    };
  };
  const [first, ...rest] = bp.areas;
  if (!first?.routes[0]) throw new Error('the blueprint has no home route');
  const extraHome = first.routes.slice(1);
  const columns = [
    ...(extraHome.length ? [{ area: `1 ${first.name}`, ids: extraHome }] : []),
    ...rest.map((a, i) => ({ area: `${i + 2} ${a.name}`, ids: a.routes })),
  ].map((c) => {
    const min = Math.min(...c.ids.map((id) => depth(info(id).path)));
    return {
      area: c.area,
      cards: c.ids.map((id) => ({ ...card(id), indent: Math.min(depth(info(id).path) - min, 3) })),
    };
  });
  return { home: card(first.routes[0]), columns };
}
