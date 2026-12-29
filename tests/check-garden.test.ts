import { describe, expect, it } from 'vitest';
import { checkGarden } from '../scripts/check-garden.ts';
import { savedGarden } from './support/saved.ts';

describe('the check of a garden file', () => {
  it.each(['the last release', 'before soil probes', 'the first release'])('finds everything in a file from %s', (version) => {
    const { ok, lines } = checkGarden(JSON.stringify(savedGarden(version)));
    expect(ok, lines.join('\n')).toBe(true);
    expect(lines.at(-1)).toBe('It opens, with everything in it.');
  });

  it('says what would be left out', () => {
    const g = savedGarden('the last release');
    g.beds[0].plantings.push({ id: 'broken' });
    const { ok, lines } = checkGarden(JSON.stringify(g));
    expect(ok).toBe(false);
    expect(lines.join('\n')).toMatch(/Left out 1 damaged plantings/);
    expect(checkGarden('{"recipes": []}')).toMatchObject({ ok: false });
  });
});
