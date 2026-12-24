import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadContract } from '../../src/figma/contract.js';
import { renderScript } from '../../src/figma/organizer.js';
import { componentPieces } from '../../src/figma/design-data.js';
import { templateData } from '../../src/figma/template-data.js';
import { pkgPath } from '../../src/root.js';

describe('files shipped with lmcap are found from the package, not the working folder', () => {
  const start = process.cwd();
  let empty = '';
  beforeEach(() => {
    empty = mkdtempSync(join(tmpdir(), 'lmcap-empty-'));
    process.chdir(empty);
  });
  afterEach(() => {
    process.chdir(start);
    rmSync(empty, { recursive: true, force: true });
  });

  it('pkgPath is absolute and keeps absolute paths', () => {
    expect(pkgPath('figma/inspect.js')).toBe(join(start, 'figma/inspect.js'));
    expect(pkgPath('/x/y.js')).toBe('/x/y.js');
  });

  it('loads the contract from an empty folder', () => {
    expect(loadContract().strategy).toBeTruthy();
  });

  it('renders organize scripts from an empty folder', () => {
    expect(renderScript('figma/inspect.js', ['1:2'], '__IDS__')).toContain('1:2');
    expect(renderScript('figma/organize.js', { x: 1 }).length).toBeGreaterThan(100);
  });

  it('reads the saved template from an empty folder', () => {
    expect(templateData('check').pageName).toBe('for claude');
    expect(Object.keys(componentPieces()).length).toBeGreaterThan(0);
  });
});
