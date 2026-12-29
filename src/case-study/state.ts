import { AppError } from '../errors.js';
import type { Store } from '../store/db.js';
import { CaseStudySchema, screensUsed, type CaseStudy } from './content.js';

/** Checks the content and that every screen and flow it names is in this run. */
export function validateCaseStudy(
  input: unknown,
  known: { screens: Set<string>; flows: Set<string> },
): CaseStudy {
  const parsed = CaseStudySchema.safeParse(input);
  const problems = parsed.success
    ? [
        ...screensUsed(parsed.data)
          .filter((x) => !known.screens.has(x.s))
          .map((x) => `${x.at}: not a captured screen of this run`),
        ...(parsed.data.flow && 'flow' in parsed.data.flow && !known.flows.has(parsed.data.flow.flow)
          ? ['flow.flow: not a flow of this run']
          : []),
      ]
    : parsed.error.issues.map((i) => `${i.path.join('.') || 'content'}: ${i.message}`.slice(0, 120));
  if (problems.length) throw new AppError('LMC-CAS-001', problems.slice(0, 8).join('; '));
  return (parsed as { data: CaseStudy }).data;
}

/** The case study of a run, or null: the user did not want one, or took it away. */
export function caseStudyOf(store: Store, runId: string): CaseStudy | null {
  const last = store.listEvents(runId, 'case-study').at(-1)?.data?.content;
  if (!last) return null;
  const parsed = CaseStudySchema.safeParse(last);
  return parsed.success ? parsed.data : null;
}

export const saveCaseStudy = (store: Store, runId: string, content: CaseStudy | null) =>
  store.event(runId, 'case-study', { content });
