import { readdirSync } from 'node:fs';

/** `app.example.co.uk` → `example.co.uk`. A rough rule, only used to suggest a login, never to use one. */
function baseDomain(host: string): string | null {
  const name = host.split('_')[0]!; // the file name writes `host:port` as `host_port`
  const labels = name.split('.');
  if (labels.length < 2 || /^[\d.]+$/.test(name)) return null;
  const n = labels.length > 2 && labels.at(-1)!.length === 2 && labels.at(-2)!.length <= 3 ? 3 : 2;
  return labels.slice(-n).join('.');
}

/** Hosts of the same site that have a saved login, when the scanned host has none. */
export function siblingLogins(authDir: string, url: string): string[] {
  const host = new URL(url).hostname;
  const base = baseDomain(host);
  if (!base) return [];
  let files: string[];
  try {
    files = readdirSync(authDir);
  } catch {
    return [];
  }
  return files
    .filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json'))
    .map((f) => f.slice(0, -5))
    .filter((h) => h !== host && baseDomain(h) === base)
    .slice(0, 3);
}
