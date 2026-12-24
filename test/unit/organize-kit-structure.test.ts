import { describe, expect, it } from 'vitest';
import { mockFigma, runScript } from './figma-mock.js';
import { gridData, gridOf } from '../../src/design/kit-grid.js';
import type { KitSet } from '../../src/design/kit-types.js';
import { capturedButton, pieces, run, text } from './kit-fixtures.js';

describe('figma/kit.js: structure of a component', () => {
  it('names layers by role, applies Auto Layout and adds Label and icon properties', async () => {
    const { comps, out } = run(true);
    const r = (await out) as Record<string, number>;
    const set = comps.findAll((n) => n.type === 'COMPONENT_SET')[0]!;
    const v = set.children[0]!;
    expect(v.findAll((n) => /^(Frame|Group|Rectangle|Vector) \d+$/.test(n.name))).toHaveLength(0);
    expect(v.findOne((n) => n.name === 'Label')).toBeTruthy();
    expect(v.findOne((n) => n.name === 'Leading Icon')).toBeTruthy();
    expect(v.layoutMode).toBe('HORIZONTAL');
    expect(v.itemSpacing).toBe(8);
    expect(v.paddingLeft).toBe(20);
    expect(v.primaryAxisSizingMode).toBe('AUTO'); // a button hugs its content
    expect(v.children.map((c) => c.name)).toEqual(['Leading Icon', 'Label']);
    const defs = Object.keys(set.componentPropertyDefinitions as object);
    expect(defs.some((k) => k.startsWith('Label#'))).toBe(true);
    expect(defs.some((k) => k.startsWith('Leading Icon#'))).toBe(true);
    expect(r.autoApplied).toBe(1);
    expect(r.autoAbsolute).toBe(0);
    expect(r.booleans).toBe(1);
    expect(r.clipped).toBe(0);
    expect(r.renamed).toBeGreaterThan(0);
  });

  it('leaves layers that do not line up where they are', async () => {
    const figma = mockFigma();
    const screens = figma.createPage();
    const comps = figma.createPage();
    const frame = figma.createFrame();
    frame.resize(1440, 900);
    screens.appendChild(frame);
    const b = capturedButton(figma, frame, false);
    b.appendChild(text(figma, 'Over', 30, 14, 60, 16)); // overlaps the first text: no row, no column
    const set: KitSet = {
      key: 'button',
      category: 'Buttons',
      name: 'Button',
      description: 'x',
      uses: 1,
      screens: 1,
      variants: [
        {
          key: 'State=Default',
          props: { State: 'Default' },
          src: { frameId: frame.id, box: { x: 100, y: 200, w: 140, h: 40 } },
          label: 'Go',
        },
      ],
    };
    const r = (await runScript(figma, 'figma/kit.js', {
      mode: 'kit',
      runId: 'r',
      pageId: comps.id,
      palette: { light: '#ffffff', dark: '#061510' },
      pieces: pieces(figma),
      levels: [],
      kit: { version: 1, sets: [{ ...set, level: 'Atoms', group: 'Buttons', grid: gridData(gridOf(set)) }] },
      colorVars: {},
    })) as Record<string, number>;
    const v = comps.findAll((n) => n.type === 'COMPONENT_SET')[0]!.children[0]!;
    expect(v.layoutMode ?? 'NONE').toBe('NONE');
    expect(r.autoAbsolute).toBe(1);
  });

  it('puts a documentation card beside the component and fills its fields', async () => {
    const doc = {
      name: 'Button / Primary',
      purpose: 'The main action.',
      anatomy: 'Container › Label.',
      properties: 'Size: Medium.',
      states: 'Observed: Default.',
      behavior: 'Activates on click.',
      usage: 'One per view.',
      accessibility: 'No issues.',
      dev: 'Height 40 px.',
    };
    const { comps, out } = run(false, doc);
    await out;
    const card = comps.findOne((n) => n.name === 'doc card')!;
    expect(card).toBeTruthy();
    const value = (field: string) =>
      card.findOne((n) => n.name === field)!.findOne((n) => n.type === 'TEXT' && n.name === 'Value')!
        .characters;
    expect(card.findOne((n) => n.type === 'TEXT' && n.name === 'Name')!.characters).toBe('Button / Primary');
    expect(value('Purpose')).toBe('The main action.');
    expect(value('Developer notes')).toBe('Height 40 px.');
    expect(value('Accessibility')).toBe('No issues.');
    const board = comps.findOne((n) => n.name.endsWith('Component + Labels'))!;
    expect(card.absoluteBoundingBox.x).toBeGreaterThan(board.absoluteBoundingBox.x + board.width); // beside, not over
  });

  it('puts sets in numbered sections, in order, and lists what was not found', async () => {
    const { comps, out } = run(
      false,
      undefined,
      {
        notFound: {
          '03 · Form Elements': ['Input / Date', 'Input / Search'],
          '02 · Buttons & Actions': ['Button / Icon'],
        },
      },
      '02 · Buttons & Actions',
    );
    const r = (await out) as Record<string, unknown>;
    const sections = comps.children.filter((n) => n.type === 'SECTION');
    expect(sections.map((x) => x.name)).toEqual(['02 · Buttons & Actions', '03 · Form Elements']);
    expect(r.notFoundRows).toBe(2);
    const forms = sections[1]!;
    const row = forms.findOne((n) => n.name === 'Not found on this site')!;
    expect(row.findAll((n) => n.type === 'TEXT').map((t) => t.characters)).toEqual([
      'Not found on this site',
      'Input / Date · Input / Search',
    ]);
    // sections are stacked in order and do not overlap
    expect(sections[1]!.y).toBeGreaterThanOrEqual(sections[0]!.y + sections[0]!.height);
    // the header of a section with nothing in it says so
    expect(
      forms
        .findAll((n) => n.type === 'TEXT')
        .some((t) => t.characters === 'None of this section was found on the site.'),
    ).toBe(true);
  });
});
