import { AppError } from '../errors.js';
import { shortHash } from '../util.js';

/** use_figma accepts at most 50,000 characters of code. Stay under it with room for the call's own wrapper. */
export const MAX_CODE = 45_000;
/** Raw characters of data per stash part. JSON-escaping can double it, so two of these fit in one call. */
const CHUNK = 20_000;

const DATA_LINE = /^const DATA = (.*);$/m;

/** Cuts text into parts of at most `size` characters, never between the two halves of an emoji. */
export function cutText(text: string, size: number): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length;) {
    let end = Math.min(text.length, at + size);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff && end - at > 1) end--;
    out.push(text.slice(at, end));
    at = end;
  }
  return out;
}

function slicesOf(code: string): string[] {
  const m = DATA_LINE.exec(code);
  if (!m)
    throw new AppError('LMC-ORG-002', `script is ${code.length} characters and has no DATA line to split`);
  return cutText(m[1]!, CHUNK);
}

export function splitCount(code: string): number {
  return code.length <= MAX_CODE ? 1 : slicesOf(code).length + 1;
}

/**
 * A script too big for one use_figma call is sent in parts: parts 1..K-1 each stash one slice of its DATA in the
 * file (plugin data on the document), and part K reads the slices back, clears them and runs the real script.
 * The data and the script are exactly the ones a single call would have carried. The stash is named after the
 * script, so two big steps running at the same time do not overwrite each other.
 */
export function scriptPart(code: string, part: number): string {
  if (code.length <= MAX_CODE) return code;
  const slices = slicesOf(code);
  const total = slices.length + 1;
  if (!Number.isInteger(part) || part < 1 || part > total)
    throw new AppError(
      'LMC-ORG-002',
      `this script needs --part 1..${total} (it is ${code.length} characters)`,
    );
  const key = `stash:${shortHash(code, 8)}:`;
  const slice = slices[part - 1];
  if (slice !== undefined)
    return `// lmcap stash ${part}/${slices.length}: carries part of the next script's data\nfigma.root.setSharedPluginData('lmcap', '${key}${part}', ${JSON.stringify(slice)});\nreturn { stashed: ${part}, chars: ${slice.length} };`;
  const read = `const DATA = JSON.parse(Array.from({ length: ${slices.length} }, (_, i) => figma.root.getSharedPluginData('lmcap', '${key}' + (i + 1))).join(''));\nfor (let i = 1; i <= ${slices.length}; i++) figma.root.setSharedPluginData('lmcap', '${key}' + i, '');`;
  return code.replace(DATA_LINE, () => read);
}
