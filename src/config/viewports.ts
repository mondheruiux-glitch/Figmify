import { devices } from 'playwright';
import { z } from 'zod';
import { AppError } from '../errors.js';

export const ViewportSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  label: z.string().min(1),
  width: z.number().int().min(240).max(3840),
  height: z.number().int().min(320).max(4320),
  deviceScaleFactor: z.number().min(1).max(3).default(1),
  isMobile: z.boolean().default(false),
  hasTouch: z.boolean().default(false),
  userAgent: z.string().optional(),
});
export type Viewport = z.infer<typeof ViewportSchema>;

const IPHONE_UA = devices['iPhone 14']!.userAgent;
const IPAD_UA = devices['iPad (gen 7)']!.userAgent;

export const PRESETS: Record<string, Viewport> = {
  desktop: {
    id: 'desktop',
    label: 'Desktop 1440',
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  },
  tablet: {
    id: 'tablet',
    label: 'Tablet 768',
    width: 768,
    height: 1024,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent: IPAD_UA,
  },
  mobile: {
    id: 'mobile',
    label: 'Mobile 390',
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent: IPHONE_UA,
  },
};

export function parseViewports(spec: string): Viewport[] {
  const out: Viewport[] = [];
  for (const token of spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const preset = PRESETS[token];
    let vp: Viewport;
    if (preset) vp = preset;
    else {
      const m = /^(\d{3,4})x(\d{3,4})(?:@([123](?:\.\d+)?))?(:mobile)?$/.exec(token);
      if (!m) throw new AppError('LMC-CFG-002', `"${token}"`);
      const [, w, h, dpr, mobile] = m;
      const parsed = ViewportSchema.safeParse({
        id: `${w}x${h}`,
        label: `${mobile ? 'Mobile' : 'Screen'} ${w}`,
        width: Number(w),
        height: Number(h),
        deviceScaleFactor: dpr ? Number(dpr) : 1,
        isMobile: Boolean(mobile),
        hasTouch: Boolean(mobile),
        userAgent: mobile ? IPHONE_UA : undefined,
      });
      if (!parsed.success) throw new AppError('LMC-CFG-002', `"${token}" is out of range`);
      vp = parsed.data;
    }
    if (out.some((v) => v.id === vp.id)) throw new AppError('LMC-CFG-002', `"${token}" is listed twice`);
    out.push(vp);
  }
  if (!out.length) throw new AppError('LMC-CFG-002', 'no sizes given');
  return out;
}
