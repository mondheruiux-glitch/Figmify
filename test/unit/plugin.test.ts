import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { draftPath } from '../../src/cli/commands/case-study.js';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const json = (rel: string) => JSON.parse(read(rel)) as Record<string, any>;

describe('plugin manifests', () => {
  const pkg = json('package.json');
  const plugin = json('.claude-plugin/plugin.json');
  const market = json('.claude-plugin/marketplace.json');

  it('plugin version equals package version (an update is only seen when it changes)', () => {
    expect(plugin.version).toBe(pkg.version);
  });

  it('the marketplace lists this plugin by the manifest name, from the repo root', () => {
    expect(plugin.name).toBe('lmcap');
    expect(market.name).toBe('figmify');
    expect(market.plugins).toHaveLength(1);
    expect(market.plugins[0].name).toBe(plugin.name);
    expect(market.plugins[0].source).toBe('./');
    expect(market.owner?.name).toBeTruthy();
  });

  it('no build output or install stamp is committed (a stamp without a build stops every new install)', () => {
    const files = execFileSync(
      'git',
      ['ls-files', '.lmcap-built', '.lmcap-bootstrap.lock', 'dist', '.lmcap'],
      {
        encoding: 'utf8',
      },
    );
    expect(files).toBe('');
    expect(read('.gitignore')).toMatch(/^\.lmcap-built$/m);
  });

  it('brings the connection to Figma, so a new user only signs in', () => {
    expect(plugin.mcpServers).toEqual({ figma: { type: 'http', url: 'https://mcp.figma.com/mcp' } });
  });

  it('the install steps Claude follows use this repository and these names', () => {
    const readme = read('README.md');
    expect(readme).toContain(`claude plugin marketplace add ${plugin.repository}`);
    expect(readme).toContain(`claude plugin install ${plugin.name}@${market.name}`);
    expect(readme).toContain('node "<installPath>/bin/lmcap.mjs" doctor');
  });

  it('the permission names in the README are those of the connection the plugin brings', () => {
    const [server] = Object.keys(plugin.mcpServers);
    expect(read('README.md')).toContain(`mcp__plugin_${plugin.name}_${server}__use_figma`);
  });

  it('gives the sign-in command for the connection the plugin brings, where there is no /mcp menu', () => {
    const [server] = Object.keys(plugin.mcpServers);
    const login = `mcp login plugin:${plugin.name}:${server}`;
    for (const file of ['README.md', 'docs/INSTALL.md', 'skills/lmcap/reference/problems.md'])
      expect(read(file), file).toContain(login);
  });

  it('the launcher exists and the skill sits where plugins look for it', () => {
    expect(read('bin/lmcap.mjs').startsWith('#!/usr/bin/env node')).toBe(true);
    expect(read('skills/lmcap/SKILL.md')).toMatch(/^---\nname: lmcap\n/);
  });
});

describe('skill lint', () => {
  const skill = read('skills/lmcap/SKILL.md');
  const references = ['accounts', 'case-study', 'choices', 'design', 'no-hooks', 'problems'].map((n) =>
    read(`skills/lmcap/reference/${n}.md`),
  );
  const everything = [skill, ...references].join('\n');
  const commands = [...read('src/cli/bin.ts').matchAll(/^\s+'?([a-z][a-z-]*)'?: async/gm)].map((m) => m[1]!);
  it('finds the registered commands', () => {
    expect(commands).toContain('scan');
    expect(commands).toContain('figma-script');
  });

  it('never tells Claude to use pnpm', () => {
    expect(everything).not.toMatch(/pnpm/);
  });

  it('stays small, and every reference file it points to exists', () => {
    expect(Buffer.byteLength(skill)).toBeLessThan(9 * 1024);
    for (const m of skill.matchAll(/reference\/([a-z-]+)\.md/g))
      expect(read(`skills/lmcap/reference/${m[1]}.md`).length).toBeGreaterThan(0);
  });

  it('runs lmcap through the launcher path and allows exactly that', () => {
    expect(skill).toContain('node "${CLAUDE_PLUGIN_ROOT}/bin/lmcap.mjs"');
    expect(skill).toMatch(/allowed-tools: Bash\(node "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/lmcap\.mjs" \*\)/);
  });

  it('every `lmcap <command>` in code spans is a registered command', () => {
    const used = [...everything.matchAll(/(?:`|&& |\| )lmcap ([a-z][a-z-]*)/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(10);
    for (const c of used) expect(commands, `unknown command: lmcap ${c}`).toContain(c);
  });

  it('a Figma connection without the capture tool leads to the sign-in, not only to "use your computer"', () => {
    expect(skill).toContain('use only the one with `generate_figma_design`');
    const problems = read('skills/lmcap/reference/problems.md');
    const connect = problems.slice(
      problems.indexOf('## Figma not connected'),
      problems.indexOf('## A Figma step'),
    );
    expect(connect).toMatch(
      /On the user's computer, give them the sign-in steps below for `plugin:lmcap:figma`/,
    );
  });

  it('asks for scripts only through placeholders: `figma-script` prints the file check and nothing else', () => {
    const used = [...everything.matchAll(/figma-script ([a-z-]+)/g)].map((m) => m[1]!);
    expect(new Set(used)).toEqual(new Set(['probe-file']));
    const calls = [...everything.matchAll(/figma-call ([a-z-]+)/g)].map((m) => m[1]!);
    expect(new Set(calls)).toEqual(new Set(['setup', 'arrange', 'inspect']));
  });

  it('asks once and runs the commands in the order of the plan: doctor, preflight, scan, loop, finish, organize, report', () => {
    const order = [
      'doctor',
      'preflight',
      'scan',
      'figma-call setup',
      'next',
      'figma-call inspect',
      'organize-next',
      'report',
    ];
    const at = order.map((c) => skill.search(new RegExp(`lmcap ${c}\\b`)));
    expect(
      at.every((n) => n >= 0),
      `missing: ${order.filter((_, i) => at[i]! < 0)}`,
    ).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // The case study is written there without an approval; `draftPath` must stay in the same folder.
    expect(skill).toContain('Edit(~/.lmcap/drafts/**)');
    expect(draftPath('run_1')).toBe(join(homedir(), '.lmcap', 'drafts', 'run_1.json'));
    // The case study comes last, when everything else is in the file.
    expect(skill.lastIndexOf('reference/case-study.md')).toBeGreaterThan(skill.indexOf('lmcap report'));
    expect(skill.match(/Always ask these three at once/g)).toHaveLength(1);
    for (const flag of ['--authorized', '--viewports desktop,tablet,mobile', '--samples 1|2|all'])
      expect(skill).toContain(flag);
    expect(skill).toContain('figma-script probe-file');
    expect(skill).toContain('canEdit:false');
  });
});
