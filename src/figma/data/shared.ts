import { type RunConfig } from '../../config/schema.js';
import { type Store } from '../../store/db.js';
import { caseStudyOf } from '../../case-study/state.js';
import { displayName, screenCodes } from '../../structure/areas.js';
import { titleFor, type Blueprint } from '../../structure/blueprint.js';
import { routePath } from '../../url/normalize.js';

export const ORGANIZE = { gap: 200, pad: 120, specWidth: 360 };
export const CATEGORIES = [
  { label: 'Screen', color: 'blue' },
  { label: 'Interaction', color: 'violet' },
  { label: 'Responsive', color: 'teal' },
  { label: 'Accessibility', color: 'orange' },
  { label: 'Dev note', color: 'yellow' },
];

/** What the Plugin API allowed on this file, from the structure step's probe. */
export interface Caps {
  annotations: boolean;
  categories: boolean;
  reactions: boolean;
  devStatus: boolean;
  export: boolean;
  thumbnail: boolean;
}

/** The page's name: the blueprint's `titles` entry when set, else the site's title. */
export const routeTitle = (store: Store, id: string) => {
  const r = store.getRoute(id);
  const stored = store.getBlueprint(r.runId)?.bp as { titles?: Record<string, string> } | undefined;
  const named = stored?.titles?.[id];
  if (named) return named;
  return displayName(titleFor(store, r), routePath(r.canonical));
};

export function pageList(
  bp: Pick<Blueprint, 'layout' | 'areas'>,
  design: { tokens?: boolean; components?: boolean; kit?: boolean; icons?: boolean } = {},
  caseStudy = false,
) {
  const screens =
    bp.layout === 'single'
      ? [{ key: 'screens', name: 'Screens' }]
      : bp.areas.map((a, i) => ({ key: `area:${a.id}`, name: `${i + 1} · ${a.name}` }));
  return [
    { key: 'cover', name: 'Cover' },
    { key: 'readme', name: 'Read me' },
    ...(caseStudy ? [{ key: 'casestudy', name: 'Case study' }] : []),
    { key: 'sitemap', name: 'Site map' },
    { key: 'flows', name: 'Flows' },
    ...(design.tokens ? [{ key: 'tokens', name: 'Design tokens' }] : []),
    ...(design.components || design.kit || design.icons ? [{ key: 'components', name: 'Components' }] : []),
    { key: 'sep1', name: '---' },
    ...screens,
    { key: 'sep2', name: '---' },
    { key: 'archive', name: 'Archive' },
    ...(bp.layout === 'per-area' ? [{ key: 'inbox', name: 'Capture inbox' }] : []),
  ];
}

export const pageKeyOf = (bp: Pick<Blueprint, 'layout'>, areaId: string) =>
  bp.layout === 'single' ? 'screens' : `area:${areaId}`;

export function structureData(store: Store, runId: string, config: RunConfig, bp: Blueprint) {
  const codes = screenCodes(bp.areas);
  const runPageId = store.getFigmaNode(runId, 'page');
  if (!runPageId) throw new Error('run page is not bound; run figma-script setup first');
  return {
    mode: 'structure' as const,
    runId,
    layout: bp.layout,
    runPageId,
    ...ORGANIZE,
    pages: pageList(bp, config.design, caseStudyOf(store, runId) !== null),
    categories: CATEGORIES,
    areas: bp.areas.map((a, i) => ({
      key: `area:${a.id}`,
      name: `${i + 1} ${a.name}`,
      page: pageKeyOf(bp, a.id),
      routes: a.routes.flatMap((id) => {
        const sectionId = store.getFigmaNode(runId, `section:${id}`);
        if (!sectionId) return [];
        const code = codes.get(id)!;
        return [
          {
            sectionId,
            code,
            name: `${code} ${routeTitle(store, id)} — ${store.getRoute(id).template}`.slice(0, 120),
          },
        ];
      }),
    })),
  };
}
