import { z } from 'zod';

export const InspectRowSchema = z.object({
  id: z.string(),
  missing: z.boolean().optional(),
  name: z.string().optional(),
  w: z.number().optional(),
  h: z.number().optional(),
  total: z.number().optional(),
  counts: z.record(z.string(), z.number()).optional(),
  imageFills: z.number().optional(),
  autoLayout: z.number().optional(),
  emptyBlocks: z.number().optional(),
  hiddenText: z.number().optional(),
  rasterOnly: z.boolean().optional(),
});

export type InspectRow = z.infer<typeof InspectRowSchema>;
export const InspectResultSchema = z.array(InspectRowSchema);

export interface VerifyVerdict {
  ok: boolean;
  reasons: string[];
}

export function verdict(row: InspectRow, hadText: boolean): VerifyVerdict {
  const reasons: string[] = [];
  if (row.missing) return { ok: false, reasons: ['node missing in Figma'] };
  if (row.rasterOnly) reasons.push('raster-only frame');
  if ((row.total ?? 0) < 3) reasons.push('too few layers');
  if (hadText && (row.counts?.TEXT ?? 0) === 0) reasons.push('text became pixels');
  if ((row.emptyBlocks ?? 0) > 0) reasons.push(`${row.emptyBlocks} empty blocks`);
  if ((row.hiddenText ?? 0) >= 3) reasons.push(`${row.hiddenText} hidden text nodes`);
  return { ok: reasons.length === 0, reasons };
}
