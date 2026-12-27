import { parseArgs } from 'node:util';
import { buildRunConfig } from '../../config/load.js';
import { loadContract } from '../../figma/contract.js';
import { measurePage, createRuntime } from '../../runtime.js';
import { emit } from '../output.js';

/** No Figma file is touched; the config needs one, so a placeholder key is used. */
const NO_FILE = 'https://www.figma.com/design/AAAAAAAAAAAAAAAAAAAAAA/size-check';

/**
 * `lmcap size --url U --authorized [--viewport desktop] [--level 0] [--compare]`
 * Measures how big a page's capture upload is, with and without lighten. Makes no Figma call.
 */
export async function size(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string' },
      viewport: { type: 'string', default: 'desktop' },
      level: { type: 'string', default: '0' },
      compare: { type: 'boolean', default: false },
      authorized: { type: 'boolean', default: false },
    },
    strict: true,
  });
  if (!values.url)
    throw new Error('usage: lmcap size --url U --authorized [--viewport desktop] [--level 0] [--compare]');
  const contract = loadContract();
  const out: Record<string, unknown> = { viewport: values.viewport, limitBytes: contract.maxBytes };
  for (const enabled of values.compare ? [false, true] : [true]) {
    const config = buildRunConfig(
      { url: values.url, figma: NO_FILE, authorized: values.authorized, viewports: values.viewport },
      { lighten: { enabled } },
    );
    const rt = createRuntime(config, contract);
    try {
      const m = await measurePage(rt, values.url, config.viewports[0]!, Number(values.level));
      out[enabled ? 'lightened' : 'asIs'] = {
        bytes: m.bytes,
        serializeMs: m.serializeMs,
        heightPx: m.heightPx,
        msPer1000px: m.heightPx ? Math.round((m.serializeMs * 1000) / m.heightPx) : null,
        ...(m.lighten
          ? {
              flattened: m.lighten.flattened,
              flattenedNodes: m.lighten.flattenedNodes,
              imagesShrunk: m.lighten.images,
              hiddenBlanked: m.lighten.hiddenBlanked,
              lightenMs: m.lighten.ms,
            }
          : {}),
      };
    } finally {
      await rt.close();
    }
  }
  emit(out);
}
