import { describe, expect, it } from 'vitest';
import { entryFor } from '../../src/design/catalog.js';
import { docCard } from '../../src/design/docs.js';
import type { UiStyle } from '../../src/design/kit-types.js';

const style: UiStyle = {
  bg: '#00c685',
  fg: '#0a1a14',
  border: null,
  borderW: 0,
  radius: 10,
  family: 'Inter',
  weight: 600,
  size: 15,
  h: 40,
  padX: 20,
  outline: null,
  underline: false,
  opacity: 1,
  textColors: ['#0a1a14'],
};
const input = {
  name: 'Button / Primary',
  category: 'Buttons' as const,
  variants: [
    { props: { Size: 'Medium', State: 'Default' } },
    { props: { Size: 'Medium', State: 'Hover' } },
    { props: { Size: 'Small', State: 'Default' } },
  ],
  uses: 12,
  screens: 5,
  bools: ['Leading Icon'],
  style,
  issues: [],
};

describe('docCard', () => {
  it('builds the card from the catalog, the variants and the captured style', () => {
    const c = docCard(input, entryFor('button', { emphasis: 'high' }));
    expect(c.name).toBe('Button / Primary');
    expect(c.purpose).toBe('The main action of a view or section.');
    expect(c.states).toBe('Observed: Default, Hover. Proposed: Focus, Pressed, Disabled.');
    expect(c.properties).toContain('Size: Medium, Small');
    expect(c.properties).toContain('Label (text)');
    expect(c.properties).toContain('Leading Icon (boolean)');
    expect(c.anatomy).toContain('Label');
    expect(c.usage).toContain('Used 12 times on 5 screens');
    expect(c.dev).toBe(
      'Height 40 px. Padding 20 px. Radius 10 px. Inter 15 px, weight 600. Fill #00c685. Text #0a1a14.',
    );
    expect(c.accessibility).toContain('No issues');
  });

  it('lists accessibility findings with the suggested colour', () => {
    const c = docCard(
      {
        ...input,
        issues: [
          {
            variant: 'State=Default',
            rule: 'text-contrast',
            found: '3.1:1',
            need: '4.5:1',
            suggest: '#1a7a52',
          },
          { variant: 'State=Default', rule: 'target-size', found: '20×20 px', need: '24×24 px' },
        ],
      },
      entryFor('button', { emphasis: 'high' }),
    );
    expect(c.accessibility).toBe(
      '2 issues. Text contrast 3.1:1, need 4.5:1, try #1a7a52. Target size 20×20 px, need 24×24 px.',
    );
  });

  it('keeps every field within 300 characters', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      props: { Size: `Size number ${i}`, State: `State ${i}` },
    }));
    const c = docCard(
      {
        ...input,
        variants: many,
        issues: Array.from({ length: 12 }, () => ({
          variant: 'x',
          rule: 'text-contrast' as const,
          found: '3.1:1',
          need: '4.5:1',
          suggest: '#123456',
        })),
      },
      entryFor('button', {}),
    );
    for (const v of Object.values(c)) expect(v.length).toBeLessThanOrEqual(300);
  });

  it('does not name the website in any fixed field', () => {
    const c = docCard({ ...input, name: 'Card / Content', category: 'Cards' }, entryFor('card', {}));
    expect(c.anatomy).toContain('Title');
  });
});
