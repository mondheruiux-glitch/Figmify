import { z } from 'zod';
import { jobLabel } from '../cli/run-context.js';
import { recordStep } from '../cli/commands/organize.js';
import { AppError } from '../errors.js';
import { AuditPartSchema } from '../figma/audit.js';
import { engineOf } from '../figma/organizer.js';
import { DEFAULT_INSTALL } from '../figma/template-data.js';
import { InspectResultSchema, verdict } from '../figma/verify.js';
import { TEMPLATE_FILE, type Relay } from './scripts.js';

const Id = z.string().regex(/^\d+:\d+$/);
const Count = z.number().int().min(0);
const Piece = z.array(z.string().max(20)).max(8).optional();

const Setup = z.object({ pageId: Id, sections: z.record(z.string(), Id) });
const Arranged = z.object({
  arranged: z.number(),
  byWidth: z.number(),
  missing: z.array(z.string()),
  orphans: z.array(z.string()),
  replaced: z.array(z.string()).default([]),
});
const Template = z.object({
  state: z.enum(['present', 'installed', 'tagged', 'untagged', 'missing', 'corrupt']),
  has: Piece,
  built: Piece,
  skipped: Piece,
});
const Audit = z.object({
  components: Count,
  sets: Count,
  instancesEditable: Count,
  defaultNames: Count,
  absolute: Count,
  clipped: Count,
  duplicates: Count,
  overlaps: Count,
  contrastFails: Count,
  missingDocs: Count,
  lists: z.record(z.string(), z.array(z.string().max(80)).max(20)).optional(),
  fidelity: z.object({
    checked: Count,
    off: z
      .array(
        z.object({
          set: z.string().max(40),
          variant: z.string().max(40),
          field: z.string().max(12),
          figma: z.string().max(12),
          site: z.string().max(12),
        }),
      )
      .max(20),
  }),
});

function read<T>(schema: z.ZodType<T>, raw: unknown, step: string): T {
  const r = schema.safeParse(raw);
  if (!r.success) throw new AppError('LMC-FIG-004', `the ${step} result is not in the expected shape`);
  return r.data;
}

/** Pieces of the "for claude" page the file still lacks, after a check. */
export function lackingPieces(check: Record<string, unknown> | null | undefined): string[] {
  const has = new Set((check?.has as string[] | undefined) ?? []);
  return DEFAULT_INSTALL.filter((t) => !has.has(t));
}

const setup = ({ store, run }: Relay, raw: unknown) => {
  const r = read(Setup, raw, 'setup');
  store.tx(() => {
    store.setFigmaNode(run.id, 'page', r.pageId);
    for (const [key, id] of Object.entries(r.sections)) store.setFigmaNode(run.id, key, id);
  });
  return { bound: Object.keys(r.sections).length + 1 };
};

const arrange = ({ store, run }: Relay, raw: unknown) => {
  const r = read(Arranged, raw, 'arrange');
  store.event(run.id, 'figma.arranged', r);
  return {
    arranged: r.arranged,
    missing: r.missing.length,
    orphans: r.orphans.length,
    replaced: r.replaced.length,
  };
};

const template = ({ store, run }: Relay, step: string, raw: unknown) => {
  const missing = (raw as { lmcapMissingCode?: unknown } | null)?.lmcapMissingCode;
  if (typeof missing === 'string') {
    store.event(run.id, 'organize.code', { hash: missing.slice(0, 20), present: false });
    throw new AppError('LMC-ORG-005', `nothing ran for ${step.slice(0, 30)}`);
  }
  const r = read(Template, raw, 'template');
  if (r.state === 'corrupt')
    throw new AppError('LMC-ORG-006', 'the template arrived damaged; nothing was built');
  store.event(run.id, 'organize.code', { hash: engineOf(TEMPLATE_FILE)!.hash, present: true });
  store.event(run.id, 'template.state', { step, ...r });
  return { state: r.state };
};

/** ok: no default names, clipping, overlaps, missing docs or duplicates. */
const kitAudit = ({ store, run }: Relay, raw: unknown) => {
  const a = read(Audit, raw, 'kit-audit');
  const problems = (['defaultNames', 'clipped', 'overlaps', 'missingDocs', 'duplicates'] as const)
    .filter((k) => a[k] > 0)
    .map((k) => `${k}: ${a[k]}`);
  store.event(run.id, 'kit.audit', a);
  return {
    ok: problems.length === 0,
    problems,
    notes: {
      absolute: a.absolute,
      contrastFails: a.contrastFails,
      fidelityOff: a.fidelity.off.length,
      fidelityChecked: a.fidelity.checked,
    },
  };
};

/** One part of the audit. The verdict needs all of them: `auditOf` in the driver. */
const audit = ({ store, run }: Relay, step: string, raw: unknown) => {
  const part = read(AuditPartSchema, raw, 'audit');
  store.event(run.id, 'audit.part', { step, part });
  return part.scope === 'file' ? { pages: 'checked' } : { screens: part.screens };
};

const inspect = ({ store, run, config }: Relay, raw: unknown) => {
  const rows = read(InspectResultSchema, raw, 'inspect');
  const vps = new Map(config.viewports.map((v) => [v.id, v]));
  const byNode = new Map(
    store
      .listJobs(run.id)
      .filter((j) => j.nodeId)
      .map((j) => [j.nodeId!, j]),
  );
  let checked = 0;
  const failed: Array<{ job: string; label: string; reasons: string[] }> = [];
  store.tx(() => {
    for (const row of rows) {
      const job = byNode.get(row.id);
      if (!job) continue;
      const v = verdict(row, (job.timings?.hasText ?? 1) > 0);
      store.setVerify(job.id, v);
      checked++;
      if (v.ok) continue;
      const state = (job.stateKey && store.getState(run.id, job.routeId, job.stateKey)?.name) || job.stateKey;
      const label = jobLabel(store.getRoute(job.routeId), vps.get(job.viewportId)!, state);
      failed.push({ job: job.id, label: label.slice(0, 60), reasons: v.reasons });
    }
  });
  return {
    checked,
    ok: checked - failed.length,
    failed: failed.slice(0, 20),
    ...(failed.length > 20 ? { moreFailed: failed.length - 20 } : {}),
  };
};

/** Stores what a step returned and gives the short summary Claude sees. Throws when the answer is not usable. */
export function recordAnswer(r: Relay, step: string, raw: unknown): Record<string, unknown> {
  switch (step.split(':')[0]) {
    case 'setup':
      return setup(r, raw);
    case 'arrange':
      return arrange(r, raw);
    case 'inspect':
      return inspect(r, raw);
    case 'template':
      return template(r, step, raw);
    case 'kit-audit':
      return kitAudit(r, raw);
    case 'audit':
      return audit(r, step, raw);
    default:
      return recordStep(r.store, r.run.id, step, raw);
  }
}
