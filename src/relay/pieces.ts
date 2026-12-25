import { fnv } from '../figma/template-data.js';
import { shortHash } from '../util.js';
import { cutText } from '../figma/split.js';

/** Longest script Claude is asked to copy by hand, wrapper included. Longer copies came back damaged. */
export const PIECE_MAX = 6_000;
const WRAPPER = 600;

/** Cuts text so that each part, written as a JSON string, stays within `max` characters. */
function cutEscaped(text: string, max: number, size = max): string[] {
  return cutText(text, size).flatMap((part) =>
    JSON.stringify(part).length <= max ? [part] : cutEscaped(part, max, Math.floor(size / 2)),
  );
}

export interface Pieces {
  /** Small scripts that each check their text and keep it in the file. Empty when the whole script fits in `run`. */
  pieces: string[];
  /** Runs the whole script once every piece is there and intact; else returns `{ lmcapPieces: [bad pieces] }`. */
  run: string;
}

/**
 * Without hooks Claude copies the script itself, so it goes in small checked pieces: a damaged piece says so and is
 * sent again alone, and nothing runs before the whole script is in the file exactly as it was written.
 */
export function piecesOf(code: string): Pieces {
  const parts = cutEscaped(code, PIECE_MAX - WRAPPER);
  const key = `piece:${shortHash(code, 10)}:`;
  const total = parts.length;
  const hash = `(s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; }`;
  // Short enough for one call: check and run at once, to save a Figma call.
  if (total === 1)
    return {
      pieces: [],
      run: `// lmcap run\nconst s = ${JSON.stringify(code)};\nconst sum = ${hash};\nif (sum(s) !== ${fnv(code)}) return { lmcapPieces: [] };\nreturn await new Function('return (async () => {\\n' + s + '\\n})()')();`,
    };
  return {
    pieces: parts.map(
      (p, i) =>
        `// lmcap piece ${i + 1}/${total}\nconst s = ${JSON.stringify(p)};\nconst sum = ${hash};\nif (sum(s) !== ${fnv(p)}) return { piece: ${i + 1}, damaged: true };\nfigma.root.setSharedPluginData('lmcap', '${key}${i + 1}', s);\nreturn { piece: ${i + 1}, ok: true };`,
    ),
    run: `// lmcap run ${total} pieces\nconst sums = ${JSON.stringify(parts.map(fnv))};\nconst sum = ${hash};\nconst got = sums.map((_, i) => figma.root.getSharedPluginData('lmcap', '${key}' + (i + 1)));\nconst bad = sums.flatMap((h, i) => (got[i] && sum(got[i]) === h ? [] : [i + 1]));\nif (bad.length) return { lmcapPieces: bad };\nconst out = await new Function('return (async () => {\\n' + got.join('') + '\\n})()')();\nsums.forEach((_, i) => figma.root.setSharedPluginData('lmcap', '${key}' + (i + 1), ''));\nreturn out;`,
  };
}
