import { type RunConfig } from '../../config/schema.js';
import { type Store } from '../../store/db.js';
import { screenCodes } from '../../structure/areas.js';
import { routeInfos, type Blueprint } from '../../structure/blueprint.js';
import { clean, viaLabel, viaOf } from '../../structure/spec.js';
import { type Caps, ORGANIZE, routeTitle } from './shared.js';
import { completedFrame, originOf } from './sitemap.js';

const ACTION_VERB = {
  click: 'Click',
  link: 'Click',
  type: 'Type in',
  select: 'Select',
  open: 'Open',
} as const;

/** Cards with a picture; the pages after them are one line each. */
const OTHER_CARDS = 24;
const WHERE: Record<string, string> = {
  nav: 'in the menu',
  header: 'in the header',
  footer: 'in the footer',
};

/** Captured pages that are in no flow, with how a visitor gets to each: the Flows page leaves out no screen. */
function otherPages(store: Store, runId: string, config: RunConfig, bp: Blueprint) {
  const codes = screenCodes(bp.areas);
  const { edges } = routeInfos(store, runId);
  const { frame } = completedFrame(store, runId);
  const inFlow = new Set(bp.flows.flatMap((f) => f.steps.map((s) => s.route)));
  const rank = (e: { cta: boolean; region: string }) => (e.region === 'nav' ? 3 : e.cta ? 2 : 1);
  const how = (id: string): string => {
    const r = store.getRoute(id);
    if (r.source === 'start') return 'The start page';
    if (r.source === '404') return 'Shown for an address that does not exist';
    const e = edges
      .filter((x) => x.to === id && x.from !== id && codes.has(x.from))
      .sort((x, y) => rank(y) - rank(x))[0];
    if (!e) return originOf({ ...r, hidden: true }, []).origin;
    const label = clean(e.trigger ?? '', 40);
    return `From ${routeTitle(store, e.from)}${label ? `: "${label}"` : ''}${WHERE[e.region] ? ` ${WHERE[e.region]}` : ''}`;
  };
  return [...codes.keys()]
    .filter((id) => !inFlow.has(id))
    .flatMap((id) => {
      // The first size it was captured at.
      const at = config.viewports.map((v) => ({ v, j: frame(id, v.id) })).find((x) => x.j);
      if (!at) return [];
      const facts = store.getScreenFacts(at.j!.id);
      return [
        {
          route: id,
          label: codes.get(id)!,
          title: routeTitle(store, id),
          how: clean(how(id), 120),
          nodeId: at.j!.nodeId!,
          width: facts?.docW ?? at.v.width,
          height: facts?.docH ?? at.v.height,
        },
      ];
    });
}

/** Every page the Flows page shows, in a flow or in the list below them. */
export const pagesOnFlows = (store: Store, runId: string, config: RunConfig, bp: Blueprint) =>
  new Set([
    ...bp.flows.flatMap((f) => f.steps.map((s) => s.route)),
    ...otherPages(store, runId, config, bp).map((o) => o.route),
  ]);
/** The parts of the Flows page, by the id its Section is tagged with. */
export const flowParts = (store: Store, runId: string, config: RunConfig, bp: Blueprint) => [
  ...bp.flows.map((f) => f.id),
  ...(otherPages(store, runId, config, bp).length ? ['others'] : []),
];

export function flowsData(store: Store, runId: string, config: RunConfig, bp: Blueprint, caps: Caps) {
  const codes = screenCodes(bp.areas);
  const edges = routeInfos(store, runId).edges;
  const rank = (e: { cta: boolean; region: string }) => (e.cta ? 2 : e.region === 'nav' ? 1 : 0);
  const viaBetween = (a: string, b: string, stateA = '', stateB = '') => {
    // Moving between two states of one page is not a link: the action caption says what was pressed.
    if (a === b && stateA !== stateB) return 'same page';
    const e = edges.filter((x) => x.from === a && x.to === b).sort((x, y) => rank(y) - rank(x))[0];
    return e ? viaLabel(viaOf(e)) : 'no direct link';
  };
  const { jobs, frame } = completedFrame(store, runId);
  const pageId = store.getFigmaNode(runId, 'page:flows');
  if (!pageId) throw new Error('organize structure step has not been bound');
  return {
    mode: 'flows' as const,
    runId,
    pageId,
    thumbnails: config.organize.thumbnails && caps.export,
    thumbWidth: 320,
    thumbScale: 4, // exported at 4× the size it is shown at
    thumbHeight: 200,
    ...ORGANIZE,
    others: otherPages(store, runId, config, bp).map(({ route: _route, ...o }) => o),
    otherCards: OTHER_CARDS,
    flows: bp.flows.map((f, fi) => ({
      id: f.id,
      name: `F${fi + 1} ${f.name}`,
      rows: config.viewports
        .filter((v) => jobs.some((j) => j.viewportId === v.id))
        .map((v) => ({
          label: v.label,
          mobile: v.isMobile,
          steps: f.steps.map((s, i) => {
            const next = f.steps[i + 1];
            const j = frame(s.route, v.id, s.state);
            const facts = j ? store.getScreenFacts(j.id) : null;
            const state = s.state ? store.getState(runId, s.route, s.state) : null;
            return {
              label: `F${fi + 1}.${i + 1} · ${codes.get(s.route)}`,
              title: `${routeTitle(store, s.route)}${state ? ` · ${clean(state.name, 30)}` : ''}`,
              via:
                i === 0
                  ? 'start'
                  : viaBetween(f.steps[i - 1]!.route, s.route, f.steps[i - 1]!.state, s.state),
              // What the visitor does to get to the next step: recorded text, or a plain "Go to" when none is known.
              action: next
                ? s.action
                  ? `${ACTION_VERB[s.action.kind]} "${clean(s.action.label, 60)}"`
                  : `Go to ${routeTitle(store, next.route)}${next.state ? ` · ${clean(store.getState(runId, next.route, next.state)?.name ?? '', 30)}` : ''}`
                : null,
              nodeId: j?.nodeId ?? null,
              width: facts?.docW ?? v.width,
              height: facts?.docH ?? v.height,
            };
          }),
        })),
    })),
  };
}
