import { AppError } from '../errors.js';

/** use_figma accepts at most 50,000 characters of code. Stay under it with room for the call's own wrapper. */
export const MAX_CODE = 45_000;
/** Raw characters of data per stash part. JSON-escaping can double it, so two of these fit in one call. */
const CHUNK = 20_000;
const KEY = 'stash';

const DATA_LINE = /^const DATA = (.*);$/m;

export function splitCount(code: string): number {
  if (code.length <= MAX_CODE) return 1;
  const m = DATA_LINE.exec(code);
  if (!m)
    throw new AppError('LMC-ORG-002', `script is ${code.length} characters and has no DATA line to split`);
  return Math.ceil(m[1]!.length / CHUNK) + 1;
}

/**
 * A script too big for one use_figma call is sent in parts: parts 1..K-1 each stash one slice of its DATA in the
 * file (plugin data on the document), and part K reads the slices back, clears them and runs the real script.
 * The data and the script are exactly the ones a single call would have carried.
 */
export function scriptPart(code: string, part: number): string {
  const total = splitCount(code);
  if (total === 1) return code;
  if (!Number.isInteger(part) || part < 1 || part > total)
    throw new AppError(
      'LMC-ORG-002',
      `this script needs --part 1..${total} (it is ${code.length} characters)`,
    );
  const m = DATA_LINE.exec(code)!;
  const data = m[1]!;
  const slices = total - 1;
  if (part < total) {
    const slice = data.slice((part - 1) * CHUNK, part * CHUNK);
    return `// lmcap stash ${part}/${slices}: carries part of the next script's data\nfigma.root.setSharedPluginData('lmcap', '${KEY}${part}', ${JSON.stringify(slice)});\nreturn { stashed: ${part}, chars: ${slice.length} };`;
  }
  const read = `const DATA = JSON.parse(Array.from({ length: ${slices} }, (_, i) => figma.root.getSharedPluginData('lmcap', '${KEY}' + (i + 1))).join(''));\nfor (let i = 1; i <= ${slices}; i++) figma.root.setSharedPluginData('lmcap', '${KEY}' + i, '');`;
  return code.replace(DATA_LINE, () => read);
}
