import { z } from 'zod';

/**
 * The words of a case study, as Claude writes them from what the user said. The sections and their limits follow
 * `skills/lmcap/reference/case-study-blueprint.md`. A section without content is left out: lmcap never fills one in.
 */
const T = (max: number) => z.string().trim().min(1).max(max);
const Url = z
  .string()
  .max(500)
  .refine((u) => /^https?:\/\/[^\s]+$/i.test(u), 'must be a web address');
const Point = z.strictObject({ title: T(80), text: T(400) });

/** A captured screen by its id, or a place where the user puts a picture that lmcap does not have. */
const Shot = z.union([
  z.strictObject({ screen: z.string().max(40), caption: T(200).optional() }),
  z.strictObject({ slot: T(120), caption: T(200).optional() }),
]);
export type Shot = z.infer<typeof Shot>;

/** What it costs is required: a decision without a cost is not a decision. */
const Cost = T(400).refine((s) => !/^(none|nothing|no|n\/?a|-)[.!]?$/i.test(s), 'name a real trade-off');
const Decision = z
  .strictObject({
    /** The decision as an instruction, 4 to 8 words. */
    title: T(90),
    goal: T(160).optional(),
    tension: T(400),
    /** Redesign: before and after. New product: options and choice. */
    before: T(400).optional(),
    after: T(400).optional(),
    options: T(400).optional(),
    choice: T(400).optional(),
    tradeoff: Cost,
    old: Shot.optional(),
    new: Shot.optional(),
  })
  .refine(
    (d) => (d.before && d.after) || (d.options && d.choice),
    'needs before and after, or options and choice',
  );

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'dates look like 2026-03-14');
const TimelineRow = z.union([
  z
    .strictObject({ task: T(60), start: Day, end: Day })
    .refine((r) => r.start <= r.end, 'ends before it starts'),
  z.strictObject({ task: T(60) }),
]);

export const CaseStudySchema = z.strictObject({
  version: z.literal(1),
  platform: z.enum(['website', 'mobile-app', 'tv-app', 'dashboard']).default('website'),
  /** Who asked for the work. A concept says on the page that the company did not order it. */
  context: z.enum(['client', 'employer', 'concept', 'own-product']),
  look: z.enum(['light', 'dark']).optional(),
  /** Verb + product + the change for people. */
  title: T(110),
  lead: T(260),
  prototype: Url.optional(),
  hero: Shot.optional(),
  facts: z.strictObject({
    role: T(120),
    team: T(160).optional(),
    timeline: T(120).optional(),
    status: T(120),
    /** What is simulated or sample data, in plain words; "Nothing is simulated" when all is real. */
    notReal: T(240),
    made: T(240).optional(),
  }),
  summary: z
    .strictObject({ problem: T(300), changed: T(300), improved: T(300).optional(), toProve: T(300) })
    .optional(),
  overview: z.strictObject({ text: T(700), brief: T(300), did: z.array(T(40)).min(1).max(7) }).optional(),
  problem: z
    .strictObject({
      text: T(300),
      findings: z.array(Point).min(1).max(4),
      picture: Shot.optional(),
      turn: z.strictObject({ from: T(160), to: T(160) }).optional(),
    })
    .optional(),
  goals: z.strictObject({ items: z.array(Point).min(1).max(5), stayed: T(400).optional() }).optional(),
  process: z
    .strictObject({
      text: T(400),
      steps: z.array(Point).min(2).max(5),
      timeline: z.array(TimelineRow).min(3).max(8).optional(),
    })
    .optional(),
  research: z
    .strictObject({
      intro: T(300),
      figures: z
        .array(
          z.strictObject({ value: T(16), text: T(200), publisher: T(80), year: T(10), url: Url.optional() }),
        )
        .min(1)
        .max(4),
      changed: T(400),
    })
    .optional(),
  review: z
    .strictObject({
      columns: z.array(T(40)).min(2).max(6),
      rows: z
        .array(z.array(T(160)).min(2).max(6))
        .min(2)
        .max(10),
      checked: T(200),
    })
    .refine((r) => r.rows.every((x) => x.length === r.columns.length), 'each row needs one cell per column')
    .optional(),
  users: z
    .array(
      z.strictObject({
        name: T(60),
        role: T(120),
        basedOn: z.enum(['interviews', 'assumptions']),
        context: T(300),
        needs: T(300),
        worries: T(300),
        design: T(300),
      }),
    )
    .min(1)
    .max(2)
    .optional(),
  journey: z
    .strictObject({
      stages: z.array(T(40)).min(3).max(5),
      rows: z
        .array(z.strictObject({ label: T(40), cells: z.array(T(160)).min(3).max(5) }))
        .min(2)
        .max(5),
      note: T(240).optional(),
    })
    .refine(
      (j) => j.rows.every((r) => r.cells.length === j.stages.length),
      'each row needs one cell per stage',
    )
    .optional(),
  /** The tree itself comes from the areas lmcap found. */
  structure: z.strictObject({ idea: T(300), moved: T(400).optional() }).optional(),
  flow: z
    .union([
      z.strictObject({ task: T(200), flow: z.string().regex(/^f\d+$/) }),
      z.strictObject({
        task: T(200),
        steps: z
          .array(
            z.strictObject({ text: T(80), kind: z.enum(['step', 'question', 'optional']).default('step') }),
          )
          .min(3)
          .max(7),
      }),
    ])
    .optional(),
  ideas: z
    .array(z.strictObject({ title: T(80), first: T(300), problem: T(300), kept: T(300) }))
    .min(1)
    .max(4)
    .optional(),
  decisions: z.array(Decision).min(1).max(5).optional(),
  dropped: z
    .strictObject({
      title: T(90),
      tried: T(400),
      failed: T(400),
      replaced: T(400),
      old: Shot.optional(),
      new: Shot.optional(),
    })
    .optional(),
  screens: z
    .array(z.strictObject({ screen: z.string().max(40), caption: T(200) }))
    .min(1)
    .max(12)
    .optional(),
  states: z
    .array(
      z.strictObject({ title: T(60), trigger: T(200), sees: T(200), next: T(200), picture: Shot.optional() }),
    )
    .min(1)
    .max(6)
    .optional(),
  /** Type, colours and contrast come from the tokens lmcap measured. */
  style: z.strictObject({ principle: T(300) }).optional(),
  accessibility: z.strictObject({ checks: z.array(Point).min(1).max(6), notTested: T(300) }).optional(),
  results: z
    .strictObject({
      /** What was measured, how and when. */
      measured: T(300),
      notKnown: T(300),
      figures: z
        .array(z.strictObject({ before: T(16), after: T(16), text: T(200) }))
        .max(3)
        .default([]),
      rows: z
        .array(z.strictObject({ where: T(80), old: T(160), new: T(160) }))
        .max(10)
        .default([]),
      worse: T(300).optional(),
    })
    .optional(),
  next: z
    .strictObject({
      tests: z
        .array(z.strictObject({ test: T(80), people: T(200), passes: T(200) }))
        .min(1)
        .max(4),
      launch: T(400).optional(),
    })
    .optional(),
  takeaways: z.array(Point).min(1).max(3).optional(),
  closing: z
    .strictObject({
      task: T(200),
      links: z
        .array(z.strictObject({ label: T(40), url: Url }))
        .max(3)
        .default([]),
    })
    .optional(),
  sources: z.array(T(300)).max(12).default([]),
});
export type CaseStudy = z.infer<typeof CaseStudySchema>;

/** The sections the blueprint marks as core, by the name the user sees. */
/** Without the style guide: lmcap draws that one itself. */
const CORE: Array<[keyof CaseStudy, string]> = [
  ['summary', '60-second summary'],
  ['overview', 'Project overview'],
  ['problem', 'The problem'],
  ['goals', 'Goals'],
  ['process', 'Process and timeline'],
  ['research', 'Research'],
  ['users', 'Users'],
  ['flow', 'User flow'],
  ['ideas', 'Ideation'],
  ['decisions', 'Key decisions'],
  ['dropped', 'The idea I dropped'],
  ['screens', 'Final screens'],
  ['accessibility', 'Accessibility'],
  ['results', 'Results'],
  ['next', 'Next steps'],
  ['takeaways', 'Key takeaways'],
  ['closing', 'Closing'],
];

/** Every string of the content, with where it is. */
function strings(v: unknown, at = ''): Array<{ at: string; s: string }> {
  if (typeof v === 'string') return [{ at, s: v }];
  if (!v || typeof v !== 'object') return [];
  return Object.entries(v).flatMap(([k, x]) => strings(x, at ? `${at}.${k}` : k));
}

export const NEEDED = /\[NEEDED\b[^\]]*\]/i;

/** The ids of the captured screens the content uses, with where. */
export const screensUsed = (c: CaseStudy) => strings(c).filter((x) => /(^|\.)screen$/.test(x.at));

/** What is not there yet. Counts and names of places only: the words are the user's. */
export function review(c: CaseStudy) {
  const all = strings(c);
  const words = all
    .filter((x) => !/(^|\.)(screen|url|prototype|flow)$/.test(x.at))
    .reduce((n, x) => n + x.s.split(/\s+/).length, 0);
  return {
    sections: CORE.filter(([k]) => c[k] !== undefined).length,
    leftOut: CORE.filter(([k]) => c[k] === undefined).map(([, name]) => name),
    /** Where the content still says [NEEDED: …]. */
    needed: all.filter((x) => NEEDED.test(x.s)).map((x) => x.at),
    /** Empty places for pictures that only the user has. */
    pictures: all.filter((x) => /(^|\.)slot$/.test(x.at)).map((x) => x.at.replace(/\.slot$/, '')),
    words,
    ...(words > 2600 ? { long: 'over 2,400 words: cut optional sections first' } : {}),
  };
}
