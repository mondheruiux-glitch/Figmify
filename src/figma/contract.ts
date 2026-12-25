import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { pkgPath } from '../root.js';

export const FigmaContractSchema = z.object({
  version: z.literal(1),
  recordedAt: z.string(),
  scriptUrl: z.url(),
  endpointTemplate: z.string().includes('{captureId}'),
  strategy: z.enum(['api', 'hash']),
  apiCall: z
    .string()
    .regex(/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/)
    .default('figma.captureForDesign'),
  selector: z.string().default('body'),
  completion: z.enum(['response', 'promise']).default('response'),
  submitMethod: z.string().default('POST'),
  maxBytes: z
    .number()
    .int()
    .positive()
    .default(50 * 1024 * 1024),
  pollIntervalMs: z.number().int().positive().default(5000),
  maxPolls: z.number().int().positive().default(10),
  nodeIdAccepts: z.array(z.enum(['SECTION', 'PAGE', 'FRAME'])).default(['PAGE']),
  pollReturnsNodeId: z.boolean().default(false),
  captureIdPattern: z.string().default('^[A-Za-z0-9_-]{8,128}$'),
});
export type FigmaContract = z.infer<typeof FigmaContractSchema>;

export function loadContract(
  path = process.env.LMCAP_CONTRACT ?? pkgPath('contract/figma-contract.json'),
): FigmaContract {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new AppError('LMC-CFG-004', `${path}: ${(e as Error).message}`);
  }
  const parsed = FigmaContractSchema.safeParse(raw);
  if (!parsed.success)
    throw new AppError('LMC-CFG-004', parsed.error.issues.map((i) => i.path.join('.')).join(', '));
  return parsed.data;
}

export function assertCaptureId(c: FigmaContract, id: string): string {
  if (!new RegExp(c.captureIdPattern).test(id))
    throw new AppError('LMC-CAP-005', JSON.stringify(id.slice(0, 40)));
  return id;
}

export const endpointFor = (c: FigmaContract, captureId: string) =>
  c.endpointTemplate.replace('{captureId}', encodeURIComponent(assertCaptureId(c, captureId)));

export const endpointPrefix = (c: FigmaContract) =>
  c.endpointTemplate.slice(0, c.endpointTemplate.indexOf('{captureId}'));

export function parseGenerateResponse(text: string) {
  const endpointParam = text.match(/figmaendpoint=([^&\s"'`<>)]+)/)?.[1];
  return {
    captureId: (text.match(/capture id generated["'`\s:=]+([A-Za-z0-9_-]{8,128})/i) ??
      text.match(/captureId["'`\s:=]+([A-Za-z0-9_-]{8,128})/))?.[1],
    scriptUrl: text.match(/https:\/\/[^\s"'`<>)]+\.js\b/)?.[0],
    endpoint: endpointParam
      ? decodeURIComponent(endpointParam)
      : text.match(/https:\/\/[^\s"'`<>)]+\/submit\b/)?.[0],
  };
}

/** What Figma says about a capture that was uploaded. An answer nobody expected counts as "ask again later". */
export function parsePollResponse(text: string): {
  status: 'completed' | 'pending' | 'failed';
  nodeId?: string;
} {
  const head = text.slice(0, 600);
  if (/has been added|\bcompleted\b|captured? complete/i.test(head) && !/not (yet )?completed?/i.test(head)) {
    const id =
      /node-id=(\d+)(?:-|%3A|:)(\d+)/i.exec(text) ?? /node ?id["'`\s:=]+(\d+):(\d+)/i.exec(text) ?? null;
    return { status: 'completed', ...(id ? { nodeId: `${id[1]}:${id[2]}` } : {}) };
  }
  if (/pending|processing|in progress|not (yet )?(ready|completed?)|still/i.test(head))
    return { status: 'pending' };
  return { status: /fail|error|expired|not found/i.test(head) ? 'failed' : 'pending' };
}

/** Field names whose value in a fresh tool answer no longer matches the recorded contract. */
export function checkDrift(c: FigmaContract, text: string): string[] {
  const p = parseGenerateResponse(text);
  const drift: string[] = [];
  if (!p.captureId) drift.push('captureId');
  if (p.scriptUrl && p.scriptUrl !== c.scriptUrl) drift.push('scriptUrl');
  if (p.endpoint && !p.endpoint.startsWith(endpointPrefix(c))) drift.push('endpointTemplate');
  return drift;
}
