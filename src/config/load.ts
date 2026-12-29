import { AppError } from '../errors.js';
import { parseFigmaFileUrl } from './figma-url.js';
import { RunConfigSchema, type RunConfig } from './schema.js';
import { parseViewports } from './viewports.js';

export interface ScanFlags {
  url: string;
  figma: string;
  authorized?: boolean;
  viewports?: string;
  maxPages?: string;
  maxDepth?: string;
  /** Pages of each kind that repeats: a number, or `all`. */
  samples?: string;
  oneOf?: string[];
  include?: string[];
  exclude?: string[];
  headed?: boolean;
  batch?: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
function merge(a: Obj, b: Obj): Obj {
  const out: Obj = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k] as Obj, v) : v;
  return out;
}

export function buildRunConfig(flags: ScanFlags, fileConfig: unknown = {}): RunConfig {
  if (!flags.authorized) throw new AppError('LMC-CFG-003');
  const { fileKey } = parseFigmaFileUrl(flags.figma);
  const fromFlags: Obj = {
    startUrl: flags.url,
    authorized: true,
    figma: { fileKey, fileUrl: flags.figma },
    ...(flags.viewports ? { viewports: parseViewports(flags.viewports) } : {}),
    discovery: {
      ...(flags.maxPages ? { maxPages: Number(flags.maxPages) } : {}),
      ...(flags.maxDepth ? { maxDepth: Number(flags.maxDepth) } : {}),
      ...(flags.samples
        ? { samplesPerTemplate: flags.samples === 'all' ? 2000 : Number(flags.samples) }
        : {}),
      ...(flags.oneOf?.length ? { oneOf: flags.oneOf } : {}),
    },
    scope: {
      ...(flags.include?.length ? { include: flags.include } : {}),
      ...(flags.exclude?.length ? { exclude: flags.exclude } : {}),
    },
    run: {
      ...(flags.headed ? { headed: true } : {}),
      ...(flags.batch ? { batchSize: Number(flags.batch) } : {}),
    },
  };
  const base: Obj = { viewports: parseViewports('desktop,tablet,mobile') };
  const merged = merge(merge(base, isObj(fileConfig) ? fileConfig : {}), fromFlags);
  const parsed = RunConfigSchema.safeParse(merged);
  if (!parsed.success)
    throw new AppError(
      'LMC-CFG-001',
      parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    );
  const config = parsed.data;
  // Menus, dialogs and form steps are looked for at these sizes: with only a tablet chosen, look at the tablet.
  const chosen = config.viewports.map((v) => v.id);
  if (!config.interactions.viewports.some((id) => chosen.includes(id)))
    config.interactions.viewports = chosen;
  return config;
}

/** `--preset handoff` turns on interaction states, design tokens, components, the UI kit and icons; an explicit config value still wins. */
export function applyPreset(fileConfig: Record<string, unknown>, preset?: string): Record<string, unknown> {
  if (!preset) return fileConfig;
  if (preset !== 'handoff') throw new AppError('LMC-CFG-001', '--preset must be "handoff"');
  const interactions = (fileConfig.interactions as Record<string, unknown> | undefined) ?? {};
  const design = (fileConfig.design as Record<string, unknown> | undefined) ?? {};
  const discovery = (fileConfig.discovery as Record<string, unknown> | undefined) ?? {};
  return {
    ...fileConfig,
    discovery: {
      maxPages: 150,
      maxDepth: 5,
      ...discovery,
      clickProbe: { enabled: true, ...((discovery.clickProbe as Record<string, unknown> | undefined) ?? {}) },
    },
    interactions: { auto: true, maxStatesPerRoute: 8, ...interactions },
    design: { tokens: true, components: true, kit: true, icons: true, swap: true, ...design },
  };
}
