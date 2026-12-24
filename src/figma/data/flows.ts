import { type RunConfig } from '../../config/schema.js';
import { type Store } from '../../store/db.js';
import { screenCodes } from '../../structure/areas.js';
import { routeInfos, type Blueprint } from '../../structure/blueprint.js';
import { clean, viaLabel, viaOf } from '../../structure/spec.js';
import { type Caps, ORGANIZE, routeTitle } from './shared.js';
import { completedFrame } from './sitemap.js';

const ACTION_VERB = {
  click: 'Click',
  link: 'Click',
  type: 'Type in',
  select: 'Select',
  open: 'Open',
} as const;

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
