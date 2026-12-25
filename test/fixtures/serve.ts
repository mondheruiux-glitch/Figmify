// @ts-expect-error Node native type stripping requires .ts extension
import { startFixtureServer } from './server.ts';
const f = await startFixtureServer(Number(process.env.FIXTURE_PORT ?? 4600));
console.log(`fixture site on ${f.base}`);
