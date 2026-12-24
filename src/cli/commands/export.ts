import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { toCss, toDtcg } from '../../design/export.js';
import { currentTokens } from '../../design/state.js';
import { exportManifest } from '../../store/manifest-export.js';
import { emit } from '../output.js';
import { openRun } from '../run-context.js';

export async function exportCmd(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { run: { type: 'string' }, out: { type: 'string' } },
    strict: true,
  });
  const { p, store, run, config } = openRun(values.run);
  try {
    const manifest = exportManifest(store, run.id);
    const outPath = values.out ?? join(p.home, 'runs', `${run.id}.manifest.json`);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n');
    const extra: Record<string, string> = {};
    if (store.listEvents(run.id, 'design.tokenset').length) {
      const { set } = currentTokens(store, run.id, config);
      const base = outPath.replace(/\.manifest\.json$|\.json$/, '');
      writeFileSync(`${base}.tokens.json`, JSON.stringify(toDtcg(set), null, 2) + '\n');
      writeFileSync(`${base}.tokens.css`, toCss(set));
      extra.tokensJson = `${base}.tokens.json`;
      extra.tokensCss = `${base}.tokens.css`;
    }
    emit({ out: outPath, routes: manifest.routes.length, captures: manifest.captures.length, ...extra });
  } finally {
    store.close();
  }
}
