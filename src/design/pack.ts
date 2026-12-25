/**
 * Sends repeated values once: a value that occurs more than once becomes `{ $: n }`, entry n of a table. The entries can
 * hold references to other entries. `figma/kit/01-setup.js` has the other direction.
 */
export function pack(value: unknown): { value: unknown; table: unknown[] } {
  const seen = new Map<string, number>();
  const count = (v: unknown): void => {
    if (!v || typeof v !== 'object') return;
    const key = JSON.stringify(v);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1) Object.values(v).forEach(count); // what is inside a repeated value is sent once with it
  };
  count(value);
  const table: unknown[] = [];
  const at = new Map<string, number>();
  const inner = (v: object): unknown =>
    Array.isArray(v) ? v.map(put) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, put(x)]));
  const put = (v: unknown): unknown => {
    if (!v || typeof v !== 'object') return v;
    const key = JSON.stringify(v);
    if (key.length < 16 || seen.get(key)! < 2) return inner(v);
    const known = at.get(key);
    if (known !== undefined) return { $: known };
    const n = table.push(null) - 1;
    at.set(key, n);
    table[n] = inner(v);
    return { $: n };
  };
  return { value: put(value), table };
}
