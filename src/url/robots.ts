export interface RobotsRules {
  allow: string[];
  disallow: string[];
  sitemaps: string[];
}

export function parseRobots(text: string, origin: string): RobotsRules {
  const rules: RobotsRules = { allow: [], disallow: [], sitemaps: [] };
  let agents: string[] = [];
  let inGroupBody = false;
  let applies = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === 'sitemap') {
      try {
        rules.sitemaps.push(new URL(value, origin).href);
      } catch {
        /* ignore */
      }
      continue;
    }
    if (key === 'user-agent') {
      if (inGroupBody) {
        agents = [];
        inGroupBody = false;
      }
      agents.push(value.toLowerCase());
      applies = agents.includes('*') || agents.includes('lmcap');
      continue;
    }
    inGroupBody = true;
    if (!applies || !value) continue;
    if (key === 'disallow') rules.disallow.push(value);
    if (key === 'allow') rules.allow.push(value);
  }
  return rules;
}

const toRegex = (pattern: string) =>
  new RegExp(
    `^${pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\\\$$/, '$')}`,
  );

/** Longest matching rule wins; Allow wins ties (Google's behavior). */
export function robotsAllows(rules: RobotsRules, pathAndQuery: string): boolean {
  let best = { len: -1, allow: true };
  for (const [list, allow] of [
    [rules.disallow, false],
    [rules.allow, true],
  ] as const) {
    for (const p of list) {
      if (toRegex(p).test(pathAndQuery) && (p.length > best.len || (p.length === best.len && allow)))
        best = { len: p.length, allow };
    }
  }
  return best.allow;
}
