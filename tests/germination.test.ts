// Germination test logging (issue #2): the tested rate stands in for the age estimate for a year,
// failed packets are listed for replacement, and a good result clears the "old seed" warning.
import { describe, it, expect } from 'vitest';
import { GERM_FLOOR, currentTest, expectedGermination, germinationError, germinationLabel, loggedTest, packetCondition, packetsToReplace, seedNeeds, shoppingListText } from '../src/core/planning/seeds.ts';
import { migrateGarden } from '../src/core/gardenfile/migrate.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import type { BedPlanting, Garden, GerminationTest, SeedPacket } from '../src/core/model/types.ts';
import { parseIso } from '../src/core/shared/util.ts';

const site = sampleGarden(new Date(2026, 0, 15)).site;
const today = parseIso('2027-02-10');

/** 16 carrots (one square) to sow directly in spring 2027. */
const carrots: BedPlanting = { id: 'c1', plantId: 'carrot', col: 0, row: 0, method: 'direct', season: 2027, plannedOn: '2027-04-01' };

function garden(seeds: SeedPacket[], plantings: BedPlanting[] = [carrots]): Garden {
  return {
    version: 1, site, beds: [newBed({ id: 'b', widthFt: 4, lengthFt: 4, plantings })], journal: [], seeds,
    notify: { dailyDigest: false, digestHour: 7, frostAlerts: false, publishSensors: false }, updatedAt: '',
  };
}

/** Carrot seed lasts about 3 years, so a 2022 packet is old for 2027. */
const packet = (germination?: GerminationTest, extra: Partial<SeedPacket> = {}): SeedPacket =>
  ({ id: 's1', plantId: 'carrot', year: 2022, amount: 'half', germination, ...extra });
const test = (sprouted: number, date = '2027-02-03', tested = 10): GerminationTest => ({ date, tested, sprouted });
const need = (seeds: SeedPacket[], at = today) => seedNeeds(garden(seeds), 2027, at)[0];

describe('tested germination rate', () => {
  it('replaces the age estimate', () => {
    expect(expectedGermination('carrot', packet(), 2027, today)).toBeCloseTo(0.3); // 0.6, halved for age
    expect(expectedGermination('carrot', packet(test(7)), 2027, today)).toBeCloseTo(0.7);
    expect(need([packet()]).seeds).toBe(67);
    expect(need([packet(test(8))]).seeds).toBe(25); // 16 / 0.8 × 1.25
  });

  it('never goes below the floor, so a 0 % result stays finite', () => {
    expect(expectedGermination('carrot', packet(test(0)), 2027, today)).toBe(GERM_FLOOR);
  });

  it('formats the result with the year only when it is not this one', () => {
    expect(germinationLabel(test(7), today)).toMatch(/^7\/10 on \D*3\D*$/);
    expect(germinationLabel(test(7, '2026-02-03'), today)).toContain('2026');
  });
});

describe('how long a test counts', () => {
  const p = packet(test(7, '2026-02-10'));

  it('includes the first anniversary and ends the day after', () => {
    expect(currentTest(p, parseIso('2027-02-10'))).not.toBeNull();
    expect(currentTest(p, parseIso('2027-02-11'))).toBeNull();
    expect(expectedGermination('carrot', p, 2027, parseIso('2027-02-11'))).toBeCloseTo(0.3);
    expect(packetCondition(p, 2027, parseIso('2027-02-11'))).toBe('old');
  });

  it('has to still count on the day the seed is sown', () => {
    // 11 months old today, 13 months old at the April sowing.
    const n = need([packet(test(9, '2026-03-01'))]);
    expect(n.status).toBe('old');
    expect(n.seeds).toBe(67);
  });

  it('keeps warning about a failed test after it expires', () => {
    const n = need([packet(test(0, '2025-03-01'), { year: 2026 })]);
    expect(n.status).toBe('have');
    expect(n.note).toMatch(/test again/);
  });
});

describe('failed and low-rate packets', () => {
  it.each([0, 4])('%i/10 is flagged for replacement, counted as fresh seed and listed', (sprouted) => {
    const n = need([packet(test(sprouted))]);
    expect(n.status).toBe('replace');
    expect(n.seeds).toBe(34); // 16 / 0.6 (fresh carrot seed) × 1.25
    const txt = shoppingListText([n], 2027, [], today);
    expect(txt).toContain('Carrot: 34 seeds');
    expect(txt).toContain('replace packet that failed its germination test');
  });

  it('half sprouted is the lowest result kept', () => {
    const n = need([packet(test(5))]);
    expect(n.status).toBe('have');
    expect(n.seeds).toBe(40);
  });

  it('flags a fresh-dated packet that failed', () => {
    expect(need([packet(test(1), { year: 2027 })]).status).toBe('replace');
  });

  it('sows from a sound packet when another one failed', () => {
    const bad = packet(test(0), { id: 'bad', year: 2027 });
    const good = packet(undefined, { id: 'good', year: 2026 });
    const n = need([bad, good]);
    expect(n.status).toBe('have');
    expect(n.packets[0].id).toBe('good');
    expect(packetsToReplace(garden([bad, good]), [n], 2027, today)).toEqual([]);
  });

  it('lists a failed packet whose crop is not in the plan', () => {
    const g = garden([packet(test(0), { id: 'x', plantId: 'beet', variety: 'Detroit' }), packet(undefined, { year: 2027 })]);
    const needs = seedNeeds(g, 2027, today);
    const replace = packetsToReplace(g, needs, 2027, today);
    expect(replace.map((p) => p.id)).toEqual(['x']);
    const txt = shoppingListText(needs, 2027, replace, today);
    expect(txt).toContain('Beet (Detroit): replace packet (tested 0/10 on');
    expect(txt).not.toContain('Everything in the plan is covered');
  });

  it('ignores empty packets', () => {
    const empty = packet(test(0), { amount: 'empty' });
    expect(need([empty]).status).toBe('need');
    expect(packetsToReplace(garden([empty], []), [], 2027, today)).toEqual([]);
  });
});

describe('old seed with a good test', () => {
  it('is no longer flagged old', () => {
    expect(need([packet()]).status).toBe('old');
    const n = need([packet(test(9))]);
    expect(n.status).toBe('have');
    expect(n.note).toMatch(/germination test: 9\/10/);
    expect(packetCondition(packet(test(9)), 2027, today)).toBe('ok');
    expect(shoppingListText([n], 2027, [], today)).toContain('Everything in the plan is covered');
  });
});

describe('validation', () => {
  it('accepts possible results, including none and all sprouted', () => {
    expect(germinationError(test(0), today)).toBeNull();
    expect(germinationError(test(10), today)).toBeNull();
  });

  it.each<[string, GerminationTest]>([
    ['none tested', test(0, '2027-02-03', 0)],
    ['negative tested', test(0, '2027-02-03', -5)],
    ['fraction tested', test(1, '2027-02-03', 9.5)],
    ['more sprouted than tested', test(11)],
    ['negative sprouted', test(-1)],
    ['fraction sprouted', test(2.5)],
    ['blank count', test(NaN)],
    ['no date', test(5, '')],
    ['impossible date', test(5, '2027-02-30')],
    ['future date', test(5, '2027-02-11')],
  ])('rejects %s', (_name, t) => {
    expect(germinationError(t, today)).not.toBeNull();
  });

  it('ignores an impossible stored test (hand-edited or imported file)', () => {
    const p = packet(test(0, '2027-02-03', 0));
    expect(loggedTest(p)).toBeNull();
    expect(expectedGermination('carrot', p, 2027, today)).toBeCloseTo(0.3);
    expect(need([p]).status).toBe('old');
  });
});

describe('saved gardens', () => {
  it('load unchanged with or without a test', () => {
    const seeds = [packet(), packet(test(7), { id: 's2' })];
    expect(migrateGarden(garden(seeds), today).seeds).toEqual(seeds);
  });
});
