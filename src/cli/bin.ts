#!/usr/bin/env node
import { fail } from './output.js';

const COMMANDS: Record<string, () => Promise<(argv: string[]) => unknown>> = {
  'capture-one': async () => (await import('./commands/capture-one.js')).captureOne,
  doctor: async () => (await import('./commands/doctor.js')).doctor,
  'demo-session': async () => (await import('./commands/demo-session.js')).demoSession,
  uuid: async () => (await import('./commands/uuid.js')).uuid,
  scan: async () => (await import('./commands/scan.js')).scan,
  next: async () => (await import('./commands/next.js')).next,
  capture: async () => (await import('./commands/capture.js')).capture,
  record: async () => (await import('./commands/record.js')).record,
  report: async () => (await import('./commands/report.js')).report,
  status: async () => (await import('./commands/status.js')).status,
  export: async () => (await import('./commands/export.js')).exportCmd,
  daemon: async () => (await import('./commands/daemon.js')).daemon,
  'figma-script': async () => (await import('./commands/figma.js')).figmaScript,
  'kit-audited': async () => (await import('./commands/figma.js')).kitAudited,
  'figma-bind': async () => (await import('./commands/figma.js')).figmaBind,
  'figma-arranged': async () => (await import('./commands/figma.js')).figmaArranged,
  'figma-verified': async () => (await import('./commands/figma-verified.js')).figmaVerified,
  recapture: async () => (await import('./commands/recapture.js')).recapture,
  blueprint: async () => (await import('./commands/blueprint.js')).blueprint,
  design: async () => (await import('./commands/design.js')).design,
  tokens: async () => (await import('./commands/tokens.js')).tokens,
  kit: async () => (await import('./commands/kit.js')).kit,
  'organize-plan': async () => (await import('./commands/organize.js')).organizePlan,
  'figma-template': async () => (await import('./commands/figma.js')).figmaTemplate,
  'figma-organized': async () => (await import('./commands/organize.js')).figmaOrganized,
  preflight: async () => (await import('./commands/preflight.js')).preflight,
  probe: async () => (await import('./commands/probe.js')).probe,
  login: async () => (await import('./commands/login.js')).login,
  bench: async () => (await import('./commands/bench.js')).bench,
  size: async () => (await import('./commands/size.js')).size,
};

const [name, ...argv] = process.argv.slice(2);
const load = name ? COMMANDS[name] : undefined;
if (!load) {
  process.stderr.write(`usage: lmcap <${Object.keys(COMMANDS).join('|')}> [options]\n`);
  process.exit(2);
}
try {
  await (
    await load()
  )(argv);
} catch (e) {
  fail(e);
}
