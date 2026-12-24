/** Runs in the page: SHA-256 hex digest of normalized body text. */
export async function textDigest(): Promise<string> {
  const norm = (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim();
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(norm));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
