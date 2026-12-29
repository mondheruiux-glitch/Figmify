import { coverTemplate } from '../templates.js';
import { type RunConfig } from '../../config/schema.js';
import { type Store } from '../../store/db.js';
import { caseStudyOf } from '../../case-study/state.js';
import { type Blueprint } from '../../structure/blueprint.js';
import { clean } from '../../structure/spec.js';
import { buildCoverage } from '../../structure/coverage.js';
import { nowIso } from '../../util.js';
import { type Caps, pageList, routeTitle } from './shared.js';
import { completedFrame } from './sitemap.js';

export function coverData(store: Store, runId: string, config: RunConfig, bp: Blueprint, caps: Caps) {
  const run = store.getRun(runId);
  const host = new URL(run.startUrl).host;
  const date = run.createdAt.slice(0, 10);
  const jobs = store.listJobs(runId);
  const done = jobs.filter((j) => j.status === 'completed');
  const node = (k: string) => store.getFigmaNode(runId, k);
  const link = (k: string) => (node(k) ? { type: 'NODE' as const, value: node(k)! } : undefined);
  const need = (k: string) => {
    const id = node(k);
    if (!id) throw new Error('organize structure step has not been bound');
    return id;
  };
  const history = store.listEvents(runId, 'organize.done').slice(-10);
  const homeId = bp.areas[0]?.routes[0];
  const shotOf = (routeId: string | undefined, vp: { id: string } | undefined) => {
    const j = routeId && vp ? completedFrame(store, runId).frame(routeId, vp.id) : null;
    const f = j ? store.getScreenFacts(j.id) : null;
    return j?.nodeId && vp
      ? {
          nodeId: j.nodeId,
          w: f?.docW ?? 1440,
          h: f?.docH ?? 900,
          label: (vp as { label?: string }).label ?? '',
        }
      : null;
  };
  const shot = (vp: { id: string } | undefined) => shotOf(homeId, vp);
  const desktop = config.viewports.find((v) => !v.isMobile);
  const mobile = config.viewports.find((v) => v.isMobile);
  // Up to 7 phone screens: the first pages of the site, in blueprint order, that have a mobile frame.
  const phones = bp.areas
    .flatMap((a) => a.routes)
    .map((r) => shotOf(r, mobile))
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .slice(0, 7);
  const homeJob = homeId && desktop ? completedFrame(store, runId).frame(homeId, desktop.id) : null;
  // The logo: the first wide svg or image icon near the top of the home page.
  const homeUi = homeJob ? store.getScreenFacts(homeJob.id)?.ui : undefined;
  const logoBox = homeUi?.icons.find((i) => i.box.y < 140 && i.box.w >= 50 && i.box.w >= i.box.h * 1.3)?.box;
  const accent = accentOf(homeJob ? (store.getScreenFacts(homeJob.id)?.colors ?? []) : []);
  const cov = buildCoverage(store, runId, config, bp);
  const pageLines = pageList(bp, config.design, caseStudyOf(store, runId) !== null)
    .filter((p) => !p.key.startsWith('sep'))
    .map((p) => ({
      text: `${p.name}: ${PAGE_HELP[p.key.startsWith('area:') ? 'area' : p.key] ?? ''}`.trim(),
      link: link(`page:${p.key}`),
    }));
  return {
    mode: 'cover' as const,
    runId,
    coverPageId: need('page:cover'),
    readmePageId: need('page:readme'),
    thumbnail: caps.thumbnail,
    exportable: caps.export,
    tpl: { web: coverTemplate('web'), mobile: coverTemplate('mobile') },
    phones,
    logo: homeJob && logoBox ? { frameId: homeJob.nodeId, box: logoBox } : null,
    cover: {
      name: homeId ? routeTitle(store, homeId) : host,
      accent,
      hero: shot(desktop),
      phone: shot(mobile),
      site: host,
      title: 'Website capture',
      date,
      status: 'Captured · as built',
      stats: [
        ['Screens', String(done.length)],
        ['Pages', String(store.listRoutes(runId, 'keep').length)],
        ['Flows', String(bp.flows.length)],
        ['Sizes', config.viewports.map((v) => v.label).join(' · ')],
      ],
    },
    readme: [
      {
        heading: 'About this file',
        lines: [
          {
            text: `Every screen was captured from ${run.startUrl} on ${date} with lmcap and Figma's capture tool. Layers are editable; they are not components.`,
          },
          {
            text: `Site type: ${bp.kind}. Screens are grouped into ${plural(bp.areas.length, 'area')} and ${plural(bp.flows.length, 'flow')}.`,
          },
        ],
      },
      { heading: 'Pages', lines: pageLines },
      {
        heading: 'What is in this file',
        lines: [
          {
            text: `${plural(cov.inFile.pages, 'page')}, ${plural(cov.inFile.screens, 'screen')} (${cov.inFile.states} of them states such as an open menu) at ${cov.inFile.sizes.join(', ')}.`,
          },
          ...(cov.inFile.hidden
            ? [
                {
                  text: `${plural(cov.inFile.hidden, 'screen')} with no link on the site: found by clicking, or in the site's own scripts. The Site map marks them.`,
                },
              ]
            : []),
          ...cov.inFile.areas.map((a) => ({
            text: `${a.first ? `${a.first.split('.')[0]} ` : ''}${clean(a.name, 40)}: ${plural(a.pages, 'page')}, ${plural(a.screens, 'screen')}`,
          })),
        ],
      },
      {
        heading: 'What is not, and why',
        lines: cov.notCaptured.length
          ? [
              ...cov.notCaptured.slice(0, 40).map((g) => ({
                text: `${g.label}: ${g.reason}. To capture it: ${g.fix}.`,
              })),
              ...(cov.notCaptured.length > 40
                ? [{ text: `And ${cov.notCaptured.length - 40} more: run lmcap report for the full list.` }]
                : []),
            ]
          : [
              {
                text: 'Nothing that lmcap found was left out. It cannot list screens it never found: a page reached only after a login, a payment or a server step may be missing.',
              },
            ],
      },
      {
        heading: 'Naming',
        lines: [
          { text: 'Area: "2 Shop". Page Section: "2.03 Product — /products/:item".' },
          {
            text: 'Frame: "2.03 Product / Desktop 1440 / Default". States replace "Default", for example "Menu open".',
          },
          { text: 'Flow: "F1 Browse and buy". Step: "F1.3 · 2.03".' },
        ],
      },
      {
        heading: 'Statuses',
        lines: [
          {
            text: 'Captured · as built: the screen shows the live site on the capture date. It is a reference, not an approved design.',
          },
          {
            text:
              config.organize.markReady && caps.devStatus
                ? 'Sections are marked Ready for dev in Dev Mode.'
                : 'Mark a Section "Ready for dev" in Dev Mode when it is approved for building.',
          },
        ],
      },
      ...(config.design.tokens || config.design.components || config.design.kit || config.design.icons
        ? [
            {
              heading: 'Design tokens and components',
              lines: [
                ...(config.design.tokens
                  ? [
                      {
                        text: 'Colours, type, spacing, radii and shadows are Figma variables and styles (collection "lmcap · site"). Layers whose value is exactly a token are linked to it, so a change to a variable changes the screens.',
                      },
                      {
                        text: 'Developers can export the same tokens from the CLI: lmcap export writes tokens.json (W3C format) and tokens.css.',
                      },
                      {
                        text: 'To share the variables with other files, publish the library in Figma: Assets → Publish.',
                      },
                    ]
                  : []),
                ...(config.design.kit
                  ? [
                      {
                        text: 'Components page: atoms, molecules and organisms, each built from the size, spacing and colours measured on the site. Larger components are made of instances of smaller ones, and everything is linked to the design tokens.',
                      },
                      {
                        text: 'The variant properties are always Size, Variant and State. Hover, focus and pressed come from the CSS of the site and were read without clicking. Each board says which states the site does not have.',
                      },
                      {
                        text: 'Buttons, tags and links are as wide as their label. Fields, cards and bars fill the room they get, between a smallest and a largest width.',
                      },
                    ]
                  : []),
                ...(config.design.icons
                  ? [
                      {
                        text: 'Icons (Components page): every distinct vector icon in the screens as a component, with its SVG paths. Names come from the page when it gave one.',
                      },
                    ]
                  : []),
                ...(config.design.components && !config.design.kit
                  ? [
                      {
                        text: 'Patterns (Components page): other UI that repeats across screens (same structure, any text), built once, with variants for colour differences.',
                      },
                    ]
                  : []),
              ],
            },
          ]
        : []),
      {
        heading: 'Annotations (Dev Mode)',
        lines: [
          {
            text: 'Screen: code, size, state, URL. Interaction: how to reach a state. Responsive: breakpoints. Accessibility. Dev note.',
          },
          {
            text: caps?.reactions
              ? 'Prototype: blue hotspots link screens on the same page, buttons that open another page or a state included. Flows are the starting points. Press Present on an area page to click through.'
              : 'Prototype links were not available in this file, so the screens are not clickable. Flows and hotspots can be added later: organize again once the file allows prototype links.',
          },
        ],
      },
      ...(bp.flowsOmitted?.length
        ? [
            {
              heading: 'More journeys',
              lines: [
                {
                  text: `The Flows page holds ${plural(bp.flows.length, 'flow')}. Also found, not drawn: ${bp.flowsOmitted
                    .slice(0, 12)
                    .map((n) => clean(n, 40))
                    .join(
                      '; ',
                    )}${bp.flowsOmitted.length > 12 ? `; and ${bp.flowsOmitted.length - 12} more` : ''}. Raise organize.maxFlows to draw them.`,
                },
              ],
            },
          ]
        : []),
      {
        heading: 'Update this file',
        lines: [
          {
            text: 'Run /lmcap again with the same site and file. Only changed pages are recaptured. Replaced frames move to Archive.',
          },
        ],
      },
      {
        heading: 'Changelog',
        lines: [
          ...[
            ...history.map(
              (e) =>
                `${e.at.slice(0, 10)}: ${String((e.data as { screens?: number })?.screens ?? '')} screens organized`,
            ),
            `${nowIso().slice(0, 10)}: ${done.length} screens organized`,
          ]
            .filter((t, i, all) => t !== all[i - 1])
            .map((text) => ({ text })),
        ],
      },
    ],
  };
}

/** The most saturated colour the site uses (design colours it already reported), or null for grey-only sites. */
export function accentOf(colors: Array<{ hex: string; share: number }>): string | null {
  let best: { hex: string; score: number } | null = null;
  for (const c of colors) {
    const n = parseInt(c.hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    if (sat < 0.3 || max < 60) continue;
    const score = sat * 2 + c.share;
    if (!best || score > best.score) best = { hex: c.hex, score };
  }
  return best?.hex ?? null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const PAGE_HELP: Record<string, string> = {
  cover: 'file cover. Right-click the Cover frame → Set as thumbnail to use it as the file preview',
  readme: 'this guide',
  casestudy: 'the story of this project: problem, decisions and results, written from your answers',
  sitemap: 'every page by area, linked to its screens',
  flows: 'key user journeys step by step',
  tokens: 'colours, type, spacing, radii and shadows as Figma variables and styles, linked to the screens',
  components: 'foundations and icons, then atoms, molecules and organisms, each on its own board',
  screens: 'all screens, one Section per area',
  area: 'screens of this area: sizes in columns, states in rows, spec card on the left',
  archive: 'frames replaced by newer captures',
  inbox: 'new captures land here before they are arranged',
};
