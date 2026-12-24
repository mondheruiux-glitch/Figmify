import { readFileSync } from 'node:fs';
import { AppError } from '../errors.js';

/** Where a cover template's slots are, read from templates/figma/for-claude/cover-*.json (IDs of the template pieces). */
export interface CoverTemplate {
  /** the template frame */
  frame: string;
  /** project name text */
  name: string;
  /** host, date and status text */
  meta: string;
  /** the `Logo here` text */
  logo: string;
  /** [label text id, value text id] for Screens, Pages, Flows */
  stats: Array<[string, string]>;
  /** website: the rectangle with an image fill inside the laptop screen */
  photo?: string;
  /** mobile: the `Device 13PM` frames; each holds a `Screenshot` frame found by name */
  devices?: string[];
}

interface Slot {
  id?: string;
  slotId?: string;
}
interface Stat {
  label?: Slot;
  value?: Slot;
}
interface CoverJson {
  source?: { nodeId?: string };
  text?: Slot[];
  meta?: Slot;
  logo?: Slot[];
  stats?: Stat[];
  photo?: Array<Slot & { device?: string }>;
}

function read(file: string): CoverJson {
  try {
    return JSON.parse(
      readFileSync(new URL(`../../templates/figma/for-claude/${file}`, import.meta.url), 'utf8'),
    ) as CoverJson;
  } catch {
    throw new AppError('LMC-TPL-001', `templates/figma/for-claude/${file}`);
  }
}

function pick(file: string, v: string | undefined, what: string): string {
  if (!v) throw new AppError('LMC-TPL-002', `${file} has no ${what}`);
  return v;
}

export function coverTemplate(kind: 'web' | 'mobile'): CoverTemplate {
  const file = kind === 'web' ? 'cover-website.json' : 'cover-mobile.json';
  const j = read(file);
  const stats = (j.stats ?? []).map((s): [string, string] => [
    pick(file, s.label?.id, 'stat label'),
    pick(file, s.value?.id, 'stat value'),
  ]);
  if (stats.length !== 3) throw new AppError('LMC-TPL-002', `${file} needs 3 stats`);
  return {
    frame: pick(file, j.source?.nodeId, 'frame id'),
    name: pick(file, j.text?.[0]?.id, 'project name'),
    meta: pick(file, j.meta?.id, 'meta text'),
    logo: pick(file, j.logo?.[0]?.slotId, 'logo slot'),
    stats,
    ...(kind === 'web'
      ? { photo: pick(file, j.photo?.[0]?.id, 'photo slot') }
      : { devices: (j.photo ?? []).map((p) => pick(file, p.device, 'device')) }),
  };
}
