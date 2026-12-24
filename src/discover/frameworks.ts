export function parseNextBuildManifest(js: string): string[] {
  const m = /sortedPages["']?\s*:\s*\[((?:[^\]"']|"[^"]*"|'[^']*')*)\]/.exec(js);
  if (!m) return [];
  return [...m[1]!.matchAll(/["']([^"']+)["']/g)]
    .map((x) => x[1]!)
    .filter((p) => p.startsWith('/') && !p.startsWith('/_') && !p.startsWith('/api') && !p.includes('['));
}
