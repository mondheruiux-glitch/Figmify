import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { AppError } from '../errors.js';

export const LocatorSchema = z.union([
  z.object({ role: z.string(), name: z.string(), exact: z.boolean().default(true) }).strict(),
  z.object({ label: z.string() }).strict(),
  z.object({ text: z.string() }).strict(),
  z.object({ testId: z.string() }).strict(),
  z.object({ css: z.string() }).strict(),
]);
export type Locator = z.infer<typeof LocatorSchema>;

export const StepSchema = z.union([
  z.object({ click: LocatorSchema }).strict(),
  z.object({ hover: LocatorSchema }).strict(),
  z.object({ fill: z.object({ target: LocatorSchema, value: z.string().max(200) }) }).strict(),
  z
    .object({
      press: z.enum(['Enter', 'Escape', 'Tab', 'Space', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']),
    })
    .strict(),
  z.object({ select: z.object({ target: LocatorSchema, value: z.string().max(200) }) }).strict(),
  z.object({ check: LocatorSchema }).strict(),
  z.object({ waitFor: z.string().max(300) }).strict(),
  z.object({ wait: z.number().int().min(0).max(5000) }).strict(),
  z.object({ scrollTo: LocatorSchema }).strict(),
  /** A wizard's Continue button: may submit its form, but only under an advance name. */
  /** `as`: the button's own label, kept so a flow can say what was pressed. */
  z.object({ advance: LocatorSchema, as: z.string().max(60).optional() }).strict(),
  /** A radio or checkbox, native or by role. */
  z.object({ choose: LocatorSchema }).strict(),
  /** A file input: gets a generated placeholder picture. */
  z.object({ upload: LocatorSchema }).strict(),
  z.object({ validate: z.object({ form: LocatorSchema.optional() }).strict() }).strict(),
]);
export type Step = z.infer<typeof StepSchema>;

export const MockSchema = z.object({
  url: z.string(),
  status: z.number().int().min(100).max(599).default(200),
  json: z.unknown().optional(),
  delayMs: z.number().int().min(0).max(120_000).optional(),
});
export type Mock = z.infer<typeof MockSchema>;

export const StateSchema = z.object({
  route: z.string().startsWith('/'),
  name: z.string().min(1).max(60),
  viewports: z.array(z.string()).optional(),
  ready: z.enum(['full', 'dom']).default('full'),
  mocks: z.array(MockSchema).default([]),
  steps: z.array(StepSchema).max(20).default([]),
});
export type StateDef = z.infer<typeof StateSchema>;

export const InteractionManifestSchema = z.object({
  version: z.literal(1),
  routes: z.array(z.string()).default([]),
  readySelectors: z.record(z.string(), z.string()).default({}),
  states: z.array(StateSchema).default([]),
});
export type InteractionManifest = z.infer<typeof InteractionManifestSchema>;

export function loadInteractionManifest(path: string): InteractionManifest {
  const r = InteractionManifestSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!r.success)
    throw new AppError('LMC-CFG-001', `${path}: ${r.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  return r.data;
}
