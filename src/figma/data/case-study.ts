import { NEEDED, type CaseStudy, type Shot } from '../../case-study/content.js';
import type { Box, Node, Size, Text, TextStyle, To } from '../../case-study/draw.js';
import { caseStudyOf } from '../../case-study/state.js';
import type { RunConfig } from '../../config/schema.js';
import { contrastRatio } from '../../design/contrast.js';
import { currentTokens } from '../../design/state.js';
import type { TokenSet } from '../../design/types.js';
import type { Store } from '../../store/db.js';
import { screenCodes } from '../../structure/areas.js';
import type { Blueprint } from '../../structure/blueprint.js';
import { clean } from '../../structure/spec.js';
import { accentOf } from './cover.js';
import { flowsData } from './flows.js';
import { routeTitle, type Caps } from './shared.js';

const PAGE = 1440;
const SIDE = 150;
const WIDE = PAGE - SIDE * 2;
/** About 68 characters of body text. */
const READ = 680;
const HALF = (WIDE - 40) / 2;

export const STYLES: Record<string, TextStyle> = {
  h1: { font: 'head', bold: true, size: 56, lh: 108 },
  h2: { font: 'head', bold: true, size: 44, lh: 110 },
  h3: { font: 'head', bold: true, size: 30, lh: 118 },
  statement: { font: 'head', bold: true, size: 32, lh: 122 },
  figure: { font: 'head', bold: true, size: 44, lh: 105 },
  lead: { font: 'text', bold: false, size: 21, lh: 150 },
  label: { font: 'text', bold: true, size: 17, lh: 140 },
  body: { font: 'text', bold: false, size: 17, lh: 160 },
  small: { font: 'text', bold: false, size: 14, lh: 150 },
  smallBold: { font: 'text', bold: true, size: 14, lh: 150 },
};

/** Without the full stop, to stand inside a sentence. */
const plain = (s: string) => s.replace(/[.\s]+$/, '');
/** Mixes two colours: `share` of the first. */
const mix = (a: string, b: string, share: number) => {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(part(a, i) * share + part(b, i) * (1 - share))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
};
/** White or black on a colour: one of the two is always readable (4.5:1 or more). */
export const onColor = (hex: string) => (contrastRatio('#ffffff', hex) >= 4.5 ? '#ffffff' : '#000000');

/** Amber for what is still missing: light amber where the text around it is light, dark amber where it is dark. */
export const noteFor = (ink: string) =>
  contrastRatio(ink, '#000000') > contrastRatio(ink, '#ffffff') ? '#fbbf24' : '#9a4207';

export function paletteFor(accent: string | null, dark: boolean) {
  const main = accent ?? (dark ? '#f4f4f2' : '#16181d');
  const bg = dark ? '#0f1115' : '#ffffff';
  return {
    main,
    onMain: onColor(main),
    bg,
    card: dark ? '#1a1d23' : '#f6f6f4',
    band: accent ? mix(main, bg, dark ? 0.16 : 0.08) : dark ? '#1a1d23' : '#f1f1ee',
    ink: dark ? '#f4f4f2' : '#16181d',
    muted: dark ? '#b3b7c2' : '#565b66',
    line: dark ? '#343943' : '#dcdde0',
    /** The band of the dropped idea: the opposite of the page. */
    deep: dark ? '#f4f4f2' : '#16181d',
    onDeep: dark ? '#16181d' : '#f4f4f2',
  };
}
type Palette = ReturnType<typeof paletteFor>;

/** What a screen of the run is called and how it is shaped, by the id of its capture. */
export function shotsOf(store: Store, runId: string, config: RunConfig, bp: Blueprint) {
  const codes = screenCodes(bp.areas);
  const sizes = new Map(config.viewports.map((v) => [v.id, v]));
  return new Map(
    store
      .listJobs(runId)
      .filter((j) => j.status === 'completed' && j.nodeId && codes.has(j.routeId) && sizes.has(j.viewportId))
      .map((j) => {
        const v = sizes.get(j.viewportId)!;
        const state = j.stateKey ? (store.getState(runId, j.routeId, j.stateKey)?.name ?? '') : '';
        return [
          j.id,
          {
            id: j.id,
            node: j.nodeId!,
            code: codes.get(j.routeId)!,
            title: clean(routeTitle(store, j.routeId), 60),
            size: v.label,
            state: clean(state, 40),
            /** height for each pixel of width */
            ratio: Math.min(2.1, v.height / v.width),
          },
        ] as const;
      }),
  );
}
type Known = ReturnType<typeof shotsOf> extends Map<string, infer S> ? S : never;

/** The look of the site: its families and its most telling colour. */
function brandOf(store: Store, runId: string, config: RunConfig, bp: Blueprint) {
  let set: TokenSet | null = null;
  if (config.design.tokens && store.listEvents(runId, 'design.tokens').length)
    set = currentTokens(store, runId, config).set;
  const fontOf = (t: TokenSet['text'][number] | undefined) =>
    t ? (t.substitute ?? { family: t.family, style: t.style }) : null;
  const byUse = [...(set?.text ?? [])].sort((a, b) => b.n - a.n);
  const head = [...(set?.text ?? [])].sort((a, b) => b.size - a.size)[0];
  const body = byUse.find((t) => t.size >= 13 && t.size <= 20) ?? byUse[0];
  const home = bp.areas[0]?.routes[0];
  const facts = store
    .listJobs(runId)
    .filter((j) => j.routeId === home && j.status === 'completed')
    .map((j) => store.getScreenFacts(j.id))
    .find((f) => f);
  const action = set?.semantic.find((s) => s.name === 'action/primary/default');
  const primary = action && set!.colors.find((c) => c.name === action.ref)?.hex;
  return {
    set,
    fonts: { head: fontOf(head), text: fontOf(body) },
    // A grey button says nothing about the brand: then the strongest colour of the home page does.
    accent: (primary && accentOf([{ hex: primary, share: 1 }])) || accentOf(facts?.colors ?? []),
  };
}

// ── building blocks ──────────────────────────────────────────────────────
type Pad = number | [number, number] | [number, number, number, number];
const padOf = (p: Pad): Box['pad'] =>
  typeof p === 'number' ? [p, p, p, p] : p.length === 2 ? [p[0], p[1], p[0], p[1]] : p;
type Opts = Partial<Omit<Box, 'k' | 'name' | 'dir' | 'kids' | 'pad'>> & { pad?: Pad };
const box = (dir: Box['dir'], name: string, kids: Array<Node | null | undefined>, o: Opts = {}): Box => {
  const { pad, ...rest } = o;
  return {
    k: 'box',
    name,
    dir,
    w: 'fill',
    ...rest,
    ...(pad === undefined ? {} : { pad: padOf(pad)! }),
    kids: kids.filter((x): x is Node => !!x),
  };
};
const col = (name: string, kids: Array<Node | null | undefined>, o?: Opts) => box('V', name, kids, o);
const row = (name: string, kids: Array<Node | null | undefined>, o?: Opts) => box('H', name, kids, o);
const text = (s: string, st: string, c: string, w: Size = 'fill', more: Partial<Text> = {}): Text => ({
  k: 'text',
  s,
  st,
  c,
  w,
  ...more,
});
/** Rows of `n` cells of the same width; the last row keeps that width. */
const grid = (name: string, cells: Node[], n: number, gap = 16): Box => {
  const w = Math.floor((WIDE - gap * (n - 1)) / n);
  const sized = cells.map((c) => (c.k === 'box' ? { ...c, w } : c));
  const rows: Box[] = [];
  for (let i = 0; i < sized.length; i += n) rows.push(row('Row', sized.slice(i, i + n), { gap, even: true }));
  return rows.length === 1 ? { ...rows[0]!, name } : col(name, rows, { gap });
};

/**
 * The page as boxes, texts and pictures. The order of the sections is the blueprint's. What the content does not have is
 * left out; the tree of pages, the type, the colours and the contrast come from the run.
 */
export function caseStudyData(store: Store, runId: string, config: RunConfig, bp: Blueprint, caps: Caps) {
  const c = caseStudyOf(store, runId);
  if (!c) throw new Error('this run has no case study');
  const pageId = store.getFigmaNode(runId, 'page:casestudy');
  if (!pageId) throw new Error('organize structure step has not been bound');
  const run = store.getRun(runId);
  const brand = brandOf(store, runId, config, bp);
  const dark = (c.look ?? (c.platform === 'tv-app' ? 'dark' : 'light')) === 'dark';
  const p = paletteFor(brand.accent, dark);
  const shots = shotsOf(store, runId, config, bp);
  const flows = flowsData(store, runId, config, bp, caps).flows;
  const node = (k: string) => store.getFigmaNode(runId, k);
  return {
    mode: 'casestudy' as const,
    runId,
    pageId,
    width: PAGE,
    exportable: caps.export,
    fonts: brand.fonts,
    styles: STYLES,
    bg: p.bg,
    sections: sectionsOf(c, {
      p,
      shots,
      flows,
      set: brand.set,
      areas: bp.areas.map((a) => ({
        name: a.name,
        pages: a.routes.map((r) => clean(routeTitle(store, r), 40)),
      })),
      host: new URL(run.startUrl).host,
      date: run.createdAt.slice(0, 10),
      components: node('page:components'),
      tokens: node('page:tokens'),
    }),
  };
}

interface Around {
  p: Palette;
  shots: Map<string, Known>;
  flows: ReturnType<typeof flowsData>['flows'];
  set: TokenSet | null;
  areas: Array<{ name: string; pages: string[] }>;
  host: string;
  date: string;
  components: string | null;
  tokens: string | null;
}

export function sectionsOf(c: CaseStudy, a: Around): Box[] {
  const { p } = a;
  const out: Array<Box | null> = [];
  const nav: Array<[string, string]> = [];

  const t = (s: string, st = 'body', color = p.ink, w: Size = 'fill', more: Partial<Text> = {}) =>
    // What is still missing must be easy to find, and hard to publish by accident.
    text(s, st, NEEDED.test(s) ? noteFor(color) : color, w, more);
  const read = (s: string, st = 'body', color = p.ink) => t(s, st, color, READ);
  const card = (name: string, kids: Array<Node | null | undefined>, o: Opts = {}) =>
    col(name, kids, { pad: 24, gap: 8, radius: 14, fill: p.card, ...o });
  const point = (x: { title: string; text: string }) =>
    card(x.title, [t(x.title, 'label'), t(x.text, 'body', p.muted)]);
  const part = (label: string, s: string | undefined, color = p.ink, soft = p.muted) =>
    s ? col(label, [t(label, 'label', color), t(s, 'body', soft)], { gap: 4 }) : null;
  const section = (
    id: string,
    title: string,
    kids: Array<Node | null | undefined>,
    o: { fill?: string; ink?: string; nav?: string } = {},
  ) => {
    if (o.nav) nav.push([o.nav, id]);
    out.push(
      col(title, [t(title, 'h2', o.ink ?? p.ink, 900), ...kids], {
        id,
        pad: [88, SIDE],
        gap: 32,
        fill: o.fill ?? p.bg,
      }),
    );
  };

  /** A picture on a quiet stage of width `w`. Phones stand in it, wide screens fill it. */
  const picture = (s: Shot | undefined, w: number, tag?: string, soft = p.muted, ink = p.ink): Box | null => {
    if (!s) return null;
    const known = 'screen' in s ? a.shots.get(s.screen) : undefined;
    if ('screen' in s && !known) return null;
    const tall = known && known.ratio > 1.2;
    const shotW = !known ? w : tall ? Math.min(280, w - 48) : w;
    const shotH = known ? Math.round(shotW * known.ratio) : Math.round(w * 0.625);
    const frame: Node = known
      ? {
          k: 'shot',
          name: `${known.code} ${known.title} · ${known.size}`,
          node: known.node,
          w: shotW,
          h: shotH,
          radius: tall ? 24 : 14,
        }
      : col('Your picture', [t((s as { slot: string }).slot, 'label', p.muted, w - 80, { center: true })], {
          w,
          h: shotH,
          radius: 14,
          stroke: p.muted,
          dash: true,
          center: true,
          middle: true,
          slot: true,
        });
    const caption = [s.caption, known && `Open screen ${known.code}`].filter(Boolean);
    return col(
      tag ? `${tag} screen` : 'Picture',
      [
        tall ? col('Stage', [frame], { w, pad: 24, radius: 14, fill: p.band, center: true }) : frame,
        row(
          'Caption',
          [
            tag
              ? row('Tag', [text(tag, 'smallBold', p.onMain, 'hug')], {
                  w: 'hug',
                  pad: [2, 10],
                  radius: 99,
                  fill: p.main,
                })
              : null,
            col(
              'Caption text',
              [
                s.caption ? t(s.caption, 'small', ink) : null,
                known ? text(caption.at(-1)!, 'small', soft, 'fill', { to: { node: known.node } }) : null,
              ],
              { gap: 2 },
            ),
          ],
          { gap: 10 },
        ),
      ],
      { w, gap: 12 },
    );
  };
  const pair = (x: { old?: Shot | undefined; new?: Shot | undefined }, ink?: string, soft?: string) =>
    x.old || x.new
      ? row('Old and new', [picture(x.old, HALF, 'Old', soft, ink), picture(x.new, HALF, 'New', soft, ink)], {
          gap: 40,
        })
      : null;
  const table = (name: string, head: string[], rows: string[][], mark = false) => {
    const w = Math.floor(WIDE / head.length);
    const line = (cells: string[], h: boolean) =>
      row(
        h ? 'Header' : clean(cells[0]!, 40),
        cells.map((s, i) => {
          const own = mark && i === cells.length - 1;
          return col('Cell', [t(s, h || i === 0 ? 'smallBold' : 'small', h ? p.onMain : p.ink)], {
            w,
            pad: [14, 16],
            ...(own && !h ? { fill: p.band } : {}),
          });
        }),
        h ? { fill: p.main } : { fill: p.card },
      );
    return col(name, [line(head, true), ...rows.map((r) => line(r, false))], {
      gap: 1,
      radius: 14,
      fill: p.line,
    });
  };
  const button = (label: string, url: string, onMain: boolean) =>
    row('Button', [text(label, 'label', onMain ? p.main : p.onMain, 'hug', { to: { url }, plain: true })], {
      w: 'hug',
      pad: [14, 26],
      radius: 99,
      fill: onMain ? p.onMain : p.main,
    });

  // ── opening ────────────────────────────────────────────────────────────
  const hero = picture(c.hero, 600);
  out.push(
    row(
      'Hero',
      [
        col(
          'Title',
          [
            t(c.title, 'h1', p.onMain),
            t(c.lead, 'lead', p.onMain),
            c.prototype
              ? button('View the live prototype', c.prototype, true)
              : c.decisions
                ? text('See the key decisions', 'label', p.onMain, 'hug', { to: { at: 'decisions' } })
                : null,
          ],
          { gap: 24, w: hero ? WIDE - 600 - 56 : 800 },
        ),
        // The picture alone: its caption would say what the title already does.
        hero ? hero.kids[0]! : null,
      ],
      { id: 'top', pad: [96, SIDE], gap: 56, fill: p.main, center: true },
    ),
  );
  const concept = c.context === 'concept' ? ' Self-initiated: the company did not order or approve it.' : '';
  const facts: Array<[string, string | undefined]> = [
    ['My role', c.facts.role],
    ['Team', c.facts.team],
    ['Timeline', c.facts.timeline],
    [
      'Status',
      `${
        // Often the status already says what is not real.
        c.facts.status.includes(c.facts.notReal.replace(/[.\s]+$/, ''))
          ? c.facts.status
          : `${c.facts.status.replace(/[.\s]+$/, '')}. ${c.facts.notReal}`
      }${concept}`,
    ],
    ['How it was made', c.facts.made],
  ];
  out.push(
    row(
      'Project facts',
      facts.flatMap(([k, v]) => (v ? [col(k, [t(k, 'small', p.muted), t(v, 'smallBold')], { gap: 4 })] : [])),
      { pad: [36, SIDE], gap: 28, fill: p.bg },
    ),
  );
  if (c.summary) {
    const s = c.summary;
    const cell = (title: string, words: string, more: Node[] = []) =>
      card(title, [t(title, 'label'), t(words, 'body', p.muted), ...more]);
    const cells = [
      cell('The problem', s.problem),
      cell(
        'What I changed',
        s.changed,
        (c.decisions ?? [])
          .slice(0, 3)
          .map((d, i) => text(`${i + 1}. ${d.title}`, 'small', p.ink, 'fill', { to: { at: `d${i + 1}` } })),
      ),
      ...(s.improved ? [cell('What improved', s.improved)] : []),
      cell('Still to prove', s.toProve),
    ];
    section('summary', 'In 60 seconds', [grid('Summary', cells, cells.length)]);
  }
  const navAt = out.length;

  // ── understand ─────────────────────────────────────────────────────────
  if (c.overview)
    section('overview', 'Project overview', [
      row(
        'Overview',
        [
          col('Product', [t(c.overview.text), part('The brief', c.overview.brief)], { gap: 20, w: READ }),
          col(
            'What I did',
            [
              t('What I did', 'label'),
              box(
                'W',
                'Tags',
                c.overview.did.map((d) =>
                  row(d, [t(d, 'small', p.ink, 'hug')], { w: 'hug', pad: [8, 14], radius: 99, fill: p.card }),
                ),
                { gap: 8 },
              ),
            ],
            { gap: 12 },
          ),
        ],
        { gap: 64 },
      ),
    ]);
  if (c.problem) {
    const shot = picture(c.problem.picture, HALF);
    const findings = c.problem.findings.map(point);
    section(
      'problem',
      'The problem',
      [
        read(c.problem.text, 'lead'),
        shot
          ? row('Findings', [col('Findings', findings, { gap: 12, w: HALF }), shot], { gap: 40 })
          : grid('Findings', findings, 2),
        c.problem.turn
          ? t(
              `So the job changed from “${plain(c.problem.turn.from)}” to “${plain(c.problem.turn.to)}”.`,
              'statement',
              p.ink,
              960,
            )
          : null,
      ],
      { nav: 'Problem' },
    );
  }
  if (c.goals)
    section('goals', 'Goals and constraints', [
      col(
        'Goals',
        c.goals.items.map((g, i) =>
          row(
            g.title,
            [
              t(String(i + 1), 'label', p.muted, 24),
              t(g.title, 'label', p.ink, 340),
              t(g.text, 'body', p.muted),
            ],
            { gap: 16 },
          ),
        ),
        { gap: 16 },
      ),
      c.goals.stayed
        ? card('What had to stay', [t('What had to stay', 'label'), t(c.goals.stayed, 'body', p.muted)])
        : null,
    ]);
  if (c.process) {
    const steps = c.process.steps.map((s, i) =>
      card(s.title, [t(String(i + 1), 'small', p.muted), t(s.title, 'label'), t(s.text, 'small', p.muted)]),
    );
    section('process', 'Process and timeline', [
      read(c.process.text),
      grid('Steps', steps, steps.length),
      c.process.timeline ? timeline(c.process.timeline, p, t) : null,
    ]);
  }
  if (c.research)
    section(
      'research',
      'Research',
      [
        read(c.research.intro),
        grid(
          'Figures',
          c.research.figures.map((f) =>
            col(
              f.value,
              [
                t(f.value, 'figure'),
                t(f.text),
                text(
                  `${f.publisher}, ${f.year}`,
                  'small',
                  p.muted,
                  'fill',
                  f.url ? { to: { url: f.url } } : {},
                ),
              ],
              { gap: 8 },
            ),
          ),
          c.research.figures.length,
          28,
        ),
        card('What it changed', [t('What it changed', 'label'), t(c.research.changed)], { fill: p.bg }),
      ],
      { fill: p.band, nav: 'Research' },
    );
  if (c.review)
    section('review', c.platform === 'tv-app' ? 'Pattern review' : 'Competitive review', [
      table('Review', c.review.columns, c.review.rows, true),
      t(c.review.checked, 'small', p.muted),
    ]);
  if (c.users)
    section(
      'users',
      'Users',
      [
        c.users.some((u) => u.basedOn === 'assumptions')
          ? read(
              'These are working personas. They are assumptions, not interviewed people, and testing will correct them.',
              'body',
              p.muted,
            )
          : null,
        grid(
          'Profiles',
          c.users.map((u) =>
            card(
              u.name,
              [
                t(u.name, 'h3'),
                t(u.role, 'body', p.muted),
                ...(c.users!.length === 1
                  ? [
                      row('Context and needs', [part('Context', u.context), part('Needs', u.needs)], {
                        gap: 40,
                      }),
                      row(
                        'Worries and answer',
                        [part('Worries', u.worries), part('What the design does', u.design)],
                        {
                          gap: 40,
                        },
                      ),
                    ]
                  : [
                      part('Context', u.context),
                      part('Needs', u.needs),
                      part('Worries', u.worries),
                      part('What the design does', u.design),
                    ]),
              ],
              { gap: 16, pad: 32 },
            ),
          ),
          c.users.length,
        ),
      ],
      { nav: 'Users' },
    );
  if (c.journey)
    section('journey', 'User journey', [
      table(
        'Journey',
        ['Stage', ...c.journey.stages],
        c.journey.rows.map((r) => [r.label, ...r.cells]),
      ),
      c.journey.note ? t(c.journey.note, 'small', p.muted) : null,
    ]);

  // ── shape ──────────────────────────────────────────────────────────────
  if (c.structure)
    section(
      'structure',
      'Information architecture',
      [
        read(c.structure.idea),
        grid(
          'Areas',
          a.areas
            .slice(0, 8)
            .map((x) =>
              card(
                x.name,
                [
                  t(x.name, 'label'),
                  ...x.pages.slice(0, 5).map((s) => t(s, 'small', p.muted)),
                  x.pages.length > 5 ? t(`and ${x.pages.length - 5} more`, 'small', p.muted) : null,
                ],
                { fill: p.bg },
              ),
            ),
          Math.min(4, Math.max(2, a.areas.length)),
        ),
        c.structure.moved ? part('What moved', c.structure.moved) : null,
      ],
      { fill: p.band, nav: 'Structure' },
    );
  if (c.flow) section('flow', 'User flow', [read(c.flow.task), flowOf(c.flow, a, t)]);
  if (c.ideas)
    section('ideas', 'Ideation', [
      grid(
        'Ideas',
        c.ideas.map((i) =>
          card(
            i.title,
            [t(i.title, 'label'), part('First', i.first), part('Problem', i.problem), part('Kept', i.kept)],
            {
              gap: 14,
            },
          ),
        ),
        Math.min(c.ideas.length, 4),
      ),
    ]);

  // ── decide ─────────────────────────────────────────────────────────────
  if (c.decisions)
    section(
      'decisions',
      'Key decisions',
      c.decisions.map((d, i) =>
        col(
          `${i + 1} ${d.title}`,
          [
            row(
              'Decision',
              [
                col('Number', [text(String(i + 1), 'label', p.onMain, 'hug')], {
                  w: 44,
                  h: 44,
                  radius: 99,
                  fill: p.main,
                  center: true,
                  middle: true,
                }),
                t(d.title, 'h3'),
              ],
              { gap: 16, center: true },
            ),
            d.goal ? t(`Goal: ${d.goal}`, 'small', p.muted) : null,
            ...(
              [
                [part('Tension', d.tension), part(d.before ? 'Before' : 'Options', d.before ?? d.options)],
                [part(d.before ? 'After' : 'Choice', d.after ?? d.choice), part('Trade-off', d.tradeoff)],
              ] as const
            ).map((two) => row('Reasons', [...two], { gap: 40 })),
            pair(d),
          ],
          { id: `d${i + 1}`, gap: 24, pad: [i ? 40 : 0, 0, 24, 0] },
        ),
      ),
      { nav: 'Decisions' },
    );
  if (c.dropped) {
    const soft = mix(p.onDeep, p.deep, 0.78);
    section(
      'dropped',
      c.dropped.title,
      [
        row(
          'The idea I dropped',
          [
            part('What I tried', c.dropped.tried, p.onDeep, soft),
            part('How it failed', c.dropped.failed, p.onDeep, soft),
            part('What replaced it', c.dropped.replaced, p.onDeep, soft),
          ],
          { gap: 32 },
        ),
        pair(c.dropped, p.onDeep, soft),
      ],
      { fill: p.deep, ink: p.onDeep },
    );
  }
  if (c.screens) {
    // Phones four in a row, wide screens two in a row.
    const tall = c.screens.filter((s) => (a.shots.get(s.screen)?.ratio ?? 0) > 1.2);
    const wide = c.screens.filter((s) => !tall.includes(s));
    const rows = (list: typeof tall, n: number, name: string) => {
      const w = Math.floor((WIDE - 24 * (n - 1)) / n);
      const cells = list.flatMap((s) => picture(s, w) ?? []);
      return cells.length ? grid(name, cells, n, 24) : null;
    };
    section('screens', 'Final screens', [rows(wide, 2, 'Wide screens'), rows(tall, 4, 'Phone screens')]);
  }
  if (c.states) {
    const w = Math.floor((WIDE - 32) / 3);
    section('states', 'States and edge cases', [
      grid(
        'States',
        c.states.map((s) =>
          card(
            s.title,
            [
              picture(s.picture, w - 48),
              t(s.title, 'label'),
              part('Trigger', s.trigger),
              part('What people see', s.sees),
              part('How they carry on', s.next),
            ],
            { gap: 12 },
          ),
        ),
        3,
      ),
    ]);
  }
  // Measured on the site, so it is there even when the user had nothing to say about it.
  if (c.style || a.set)
    section('style', 'Style guide', styleGuide(c.style?.principle, a, t, read), { nav: 'Style guide' });
  if (c.accessibility)
    section('accessibility', 'Accessibility', [
      grid('Checks', c.accessibility.checks.map(point), 3),
      part('Not tested', c.accessibility.notTested),
    ]);

  // ── prove ──────────────────────────────────────────────────────────────
  if (c.results) {
    const r = c.results;
    section(
      'results',
      'Results',
      [
        r.figures.length
          ? grid(
              'Figures',
              r.figures.map((f) =>
                card(f.text, [t(`${f.before} → ${f.after}`, 'figure'), t(f.text, 'body', p.muted)]),
              ),
              r.figures.length,
            )
          : null,
        r.rows.length
          ? table(
              'Old and new',
              ['Where', 'Old', 'New'],
              r.rows.map((x) => [x.where, x.old, x.new]),
              true,
            )
          : null,
        row(
          'Evidence',
          [
            part('How it was measured', r.measured),
            part('Not known yet', r.notKnown),
            part('Worse or unfinished', r.worse),
          ],
          { gap: 32 },
        ),
      ],
      { nav: 'Results' },
    );
  }
  if (c.next)
    section('next', 'Next steps', [
      table(
        'Tests',
        ['Test', 'People and tasks', 'It passes if'],
        c.next.tests.map((x) => [x.test, x.people, x.passes]),
      ),
      part('Before launch', c.next.launch),
    ]);
  if (c.takeaways)
    section('takeaways', 'Key takeaways', [grid('Lessons', c.takeaways.map(point), c.takeaways.length)]);
  if (c.closing)
    out.push(
      col(
        'Closing',
        [
          t('Thank you for reading', 'h2', p.onMain, 900, { center: true }),
          t(c.closing.task, 'lead', p.onMain, READ, { center: true }),
          c.prototype ? button('View the live prototype', c.prototype, true) : null,
          c.closing.links.length
            ? row(
                'Links',
                c.closing.links.map((l) => text(l.label, 'label', p.onMain, 'hug', { to: { url: l.url } })),
                { w: 'hug', gap: 32 },
              )
            : null,
        ],
        { id: 'closing', pad: [88, SIDE], gap: 24, fill: p.main, center: true },
      ),
    );
  out.push(
    col(
      'Sources and credits',
      [
        t('Sources and credits', 'smallBold'),
        t(`Final screens captured from ${a.host} on ${a.date}.`, 'small', p.muted),
        ...c.sources.map((s) => t(s, 'small', p.muted)),
      ],
      { pad: [40, SIDE], gap: 6, fill: p.bg },
    ),
  );

  if (nav.length > 1)
    out.splice(
      navAt,
      0,
      row(
        'Sections',
        nav.map(([label, id]) =>
          row(label, [text(label, 'small', p.ink, 'hug', { to: { at: id }, plain: true })], {
            w: 'hug',
            pad: [9, 16],
            radius: 99,
            stroke: p.line,
          }),
        ),
        { pad: [16, SIDE], gap: 8, fill: p.bg },
      ),
    );
  const page = out.filter((x): x is Box => !!x);
  // Between two sections of one colour one space is enough: the first one's.
  return page.map((s, i) => {
    const [top, right, bottom, left] = s.pad ?? [0, 0, 0, 0];
    const before = page[i - 1];
    const shared = i > 1 && s.fill === before!.fill && (before!.pad?.[2] ?? 0) >= 80;
    return shared && top >= 80 ? { ...s, pad: [8, right, bottom, left] } : s;
  });
}

type Write = (s: string, st?: string, color?: string, w?: Size, more?: Partial<Text>) => Text;

/** Bars on real dates; without dates only the order is known, and the caption says so. */
function timeline(
  rows: NonNullable<NonNullable<CaseStudy['process']>['timeline']>,
  p: Palette,
  t: Write,
): Box {
  const track = WIDE - 280;
  const dated = rows.every((r) => 'start' in r);
  const at = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  const spans = rows.map((r, i) =>
    dated && 'start' in r ? { from: at(r.start), to: at(r.end) + 1 } : { from: i, to: i + 1 },
  );
  const first = Math.min(...spans.map((s) => s.from));
  const all = Math.max(...spans.map((s) => s.to)) - first;
  return col(
    'Timeline',
    [
      ...rows.map((r, i) => {
        const s = spans[i]!;
        const left = Math.round(((s.from - first) / all) * track);
        const wide = Math.max(8, Math.min(track - left, Math.round(((s.to - s.from) / all) * track)));
        return row(
          r.task,
          [
            t(r.task, 'small', p.ink, 260),
            row('Track', [row('Bar', [], { w: wide, h: 14, radius: 7, fill: p.main })], {
              w: track,
              pad: [0, 0, 0, left],
            }),
          ],
          { gap: 20, center: true },
        );
      }),
      t(
        dated
          ? `${rows.map((r) => ('start' in r ? r.start : '')).sort()[0]} to ${rows
              .map((r) => ('end' in r ? r.end : ''))
              .sort()
              .at(-1)}`
          : 'Build order, not days',
        'small',
        p.muted,
      ),
    ],
    { gap: 10 },
  );
}

/** The main path: the pages of a flow lmcap found, or steps in words. */
function flowOf(f: NonNullable<CaseStudy['flow']>, a: Around, t: Write): Box | null {
  const { p } = a;
  const gap = 16;
  const cells = (n: number) => Math.floor((WIDE - gap * (n - 1)) / n);
  if ('steps' in f) {
    const w = cells(f.steps.length);
    return row(
      'Steps',
      f.steps.map((s, i) =>
        col(
          `Step ${i + 1}`,
          [
            t(
              `${i + 1}${s.kind === 'question' ? ' · Question' : s.kind === 'optional' ? ' · Optional' : ''}`,
              'small',
              p.muted,
            ),
            t(s.text, 'label'),
          ],
          {
            w,
            gap: 6,
            pad: s.kind === 'question' ? [24, 28] : 20,
            radius: s.kind === 'question' ? 44 : 14,
            fill: s.kind === 'question' ? p.band : p.card,
            ...(s.kind === 'optional' ? { stroke: p.muted, dash: true } : {}),
          },
        ),
      ),
      { gap },
    );
  }
  const found = a.flows.find((x) => x.id === f.flow);
  const line = found?.rows[0];
  if (!line) return null;
  const steps = line.steps.slice(0, 7);
  const w = cells(Math.max(4, steps.length));
  const ratio = line.mobile ? 1.9 : 0.625;
  return row(
    'Steps',
    steps.map((s, i) =>
      col(
        `Step ${i + 1}`,
        [
          s.nodeId
            ? { k: 'shot', name: s.title, node: s.nodeId, w, h: Math.round(w * ratio), radius: 10 }
            : null,
          t(`${i + 1}. ${s.title}`, 'smallBold', p.ink, 'fill', s.nodeId ? { to: { node: s.nodeId } } : {}),
          s.action && i < steps.length - 1 ? t(`${s.action} →`, 'small', p.muted) : null,
        ],
        { w, gap: 8 },
      ),
    ),
    { gap },
  );
}

/** Type, colours and contrast as measured on the site, and a way to the pages that hold all of them. */
function styleGuide(
  principle: string | undefined,
  a: Around,
  t: Write,
  read: (s: string) => Text,
): Array<Node | null> {
  const { p, set } = a;
  const more = (
    [
      ['Every design token', a.tokens],
      ['Every component', a.components],
    ] as const
  ).flatMap(([label, id]) => (id ? [text(label, 'label', p.ink, 'hug', { to: { node: id } })] : []));
  const links = more.length ? row('More', more, { gap: 32 }) : null;
  const intro = principle ? read(principle) : null;
  if (!set) return [intro, links];
  const hexOf = (name: string) => {
    const role = set.semantic.find((s) => s.name === name);
    return role && set.colors.find((c) => c.name === role.ref)?.hex;
  };
  const colours = (
    set.semantic.length ? set.semantic.map((s) => ({ name: s.name, hex: hexOf(s.name)! })) : set.colors
  )
    .filter((c, i, all) => all.findIndex((x) => x.hex === c.hex) === i)
    .slice(0, 8);
  const type = [...set.text].sort((x, y) => y.size - x.size).slice(0, 6);
  const surface = hexOf('surface/default');
  const action = hexOf('action/primary/default');
  const pairs: Array<[string, string | undefined, string | undefined]> = [
    ['Text on the page', hexOf('text/primary'), surface],
    ['Quiet text on the page', hexOf('text/secondary'), surface],
    ['Text on the main button', hexOf('text/on-action'), action],
  ];
  const ratios = pairs.flatMap(([label, x, y]) => {
    if (!x || !y) return [];
    const r = contrastRatio(x, y);
    // Rounded down: 4.46 must not be shown as a pass.
    const shown = (Math.floor(r * 10) / 10).toFixed(1);
    return [
      `${label}: ${shown}:1, ${r >= 4.5 ? 'passes' : r >= 3 ? 'passes for large text only' : 'too low'}`,
    ];
  });
  return [
    intro,
    type.length
      ? col(
          'Type',
          [
            t('Type', 'label'),
            ...type.map((x) =>
              row(
                x.name,
                [
                  t(x.name, 'smallBold', p.ink, 260),
                  t(`${x.family} ${x.style}, ${Math.round(x.size * 10) / 10} px`, 'small', p.muted),
                ],
                {
                  gap: 20,
                },
              ),
            ),
          ],
          { gap: 8 },
        )
      : null,
    colours.length
      ? col(
          'Colour',
          [
            t('Colour', 'label'),
            grid(
              'Swatches',
              colours.map((x) =>
                col(
                  x.name,
                  [
                    row('Swatch', [], { h: 72, radius: 12, fill: x.hex, stroke: p.line }),
                    t(x.name, 'smallBold'),
                    t(x.hex, 'small', p.muted),
                  ],
                  { gap: 4 },
                ),
              ),
              4,
            ),
          ],
          { gap: 12 },
        )
      : null,
    ratios.length
      ? col('Contrast', [t('Contrast', 'label'), ...ratios.map((s) => t(s, 'small', p.muted))], { gap: 6 })
      : null,
    links,
  ];
}
