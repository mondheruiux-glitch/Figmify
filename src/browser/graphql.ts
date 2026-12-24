const stripComments = (q: string) => q.replace(/#[^\n\r]*/g, '');

/** True only when every operation in the body is a plain query. Persisted queries can't be checked, so they are refused. */
export function isReadOnlyGraphQL(body: string | null): boolean {
  if (!body) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return false;
  }
  const ops = Array.isArray(parsed) ? parsed : [parsed];
  return (
    ops.length > 0 &&
    ops.every((op) => {
      const q = (op as { query?: unknown } | null)?.query;
      if (typeof q !== 'string') return false;
      const doc = stripComments(q);
      return /^\s*(query\b|\{)/.test(doc) && !/(^|\})\s*(mutation|subscription)\b/.test(doc);
    })
  );
}
