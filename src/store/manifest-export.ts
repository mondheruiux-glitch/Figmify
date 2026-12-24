import { z } from 'zod';
import type { RunConfig } from '../config/schema.js';
import type { Store } from './db.js';

export const ManifestSchema = z.object({
  version: z.literal(1),
  run: z.object({
    id: z.string(),
    startUrl: z.string(),
    figmaFileUrl: z.string(),
    figmaFileKey: z.string(),
    status: z.string(),
    createdAt: z.string(),
  }),
  viewports: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      width: z.number(),
      height: z.number(),
      deviceScaleFactor: z.number(),
    }),
  ),
  routes: z.array(
    z.object({
      id: z.string(),
      url: z.string(),
      title: z.string().nullable(),
      depth: z.number(),
      source: z.string(),
      template: z.string(),
      status: z.string(),
      skipReason: z.string().nullable(),
      duplicateOf: z.string().nullable(),
    }),
  ),
  captures: z.array(
    z.object({
      job: z.string(),
      route: z.string(),
      viewport: z.string(),
      state: z.string(),
      status: z.string(),
      attempts: z.number(),
      captureId: z.string().nullable(),
      figmaNodeId: z.string().nullable(),
      figmaParentId: z.string().nullable(),
      error: z.object({ code: z.string(), message: z.string() }).nullable(),
      duplicateOf: z.string().nullable(),
      timings: z.record(z.string(), z.number()).nullable(),
      updatedAt: z.string(),
    }),
  ),
});
export type Manifest = z.infer<typeof ManifestSchema>;

export function exportManifest(store: Store, runId: string): Manifest {
  const run = store.getRun(runId);
  const config = run.config as RunConfig;
  return ManifestSchema.parse({
    version: 1,
    run: {
      id: run.id,
      startUrl: run.startUrl,
      figmaFileUrl: run.fileUrl,
      figmaFileKey: run.fileKey,
      status: run.status,
      createdAt: run.createdAt,
    },
    viewports: config.viewports.map(({ id, label, width, height, deviceScaleFactor }) => ({
      id,
      label,
      width,
      height,
      deviceScaleFactor,
    })),
    routes: store.listRoutes(runId).map((r) => ({
      id: r.id,
      url: r.canonical,
      title: r.title,
      depth: r.depth,
      source: r.source,
      template: r.template,
      status: r.status,
      skipReason: r.skipReason,
      duplicateOf: r.duplicateOf,
    })),
    captures: store.listJobs(runId).map((j) => ({
      job: j.id,
      route: j.routeId,
      viewport: j.viewportId,
      state: j.stateKey,
      status: j.status,
      attempts: j.attempts,
      captureId: j.captureId,
      figmaNodeId: j.nodeId,
      figmaParentId: j.parentNodeId,
      error: j.errorCode ? { code: j.errorCode, message: j.errorMessage ?? '' } : null,
      duplicateOf: j.duplicateOf,
      timings: j.timings,
      updatedAt: j.updatedAt,
    })),
  });
}
