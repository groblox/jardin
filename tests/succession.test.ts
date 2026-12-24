import { describe, it, expect } from 'vitest';
import { scheduleSlot, scheduleNear, canMoveTo } from '../src/core/planning/slots.ts';
import { occupancyAt, plantingInterval, seasonToShow, squareHistory } from '../src/core/planning/occupancy.ts';
import { rotationIssues } from '../src/core/planning/rotation.ts';
import { followOns } from '../src/core/planning/succession.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { migrateGarden } from '../src/core/gardenfile/migrate.ts';
import { getPlant } from '../src/core/crops/plants.ts';
import { bedKc } from '../src/core/water/soilwater.ts';
import type { BedPlanting } from '../src/core/model/types.ts';

const site = sampleGarden(new Date(2025, 0, 10)).site; // last frost 04-15, first frost 10-25

describe('succession', () => {
  it('schedules beans after spring lettuce in the same square', () => {
    const lettuce: BedPlanting = { id: 'l', plantId: 'lettuce', col: 0, row: 0, method: 'direct', season: 2025 };
    const bed = newBed({ plantings: [lettuce] });
    const lettuceEnd = plantingInterval(lettuce, site).end;
    const r = scheduleSlot(bed, site, getPlant('bean'), 'direct', 0, 0, 2025);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.start.getTime()).toBeGreaterThanOrEqual(lettuceEnd.getTime());
  });

  it('refuses a tender crop that could not mature before frost', () => {
    const tomato: BedPlanting = { id: 't', plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 2025 };
    const bed = newBed({ plantings: [tomato] });
    const r = scheduleSlot(bed, site, getPlant('pepper'), 'transplant', 0, 0, 2025);
    expect(r.ok).toBe(false);
  });

  it('allows a fall crop of spinach after summer beans', () => {
    const bean: BedPlanting = { id: 'b', plantId: 'bean', col: 0, row: 0, method: 'direct', season: 2025, plannedOn: '2025-05-20' };
    const bed = newBed({ plantings: [bean] });
    const r = scheduleSlot(bed, site, getPlant('spinach'), 'direct', 0, 0, 2025, { earliest: new Date(2025, 6, 1) });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.start.getMonth()).toBeGreaterThanOrEqual(7); // fall window (Aug/Sep)
  });

  it('occupancy depends on the date', () => {
    const bed = newBed({ plantings: [
      { id: 'l', plantId: 'radish', col: 0, row: 0, method: 'direct', season: 2025, plannedOn: '2025-03-20' },
      { id: 'b', plantId: 'bean', col: 0, row: 0, method: 'direct', season: 2025, plannedOn: '2025-05-15' },
    ] });
    expect(occupancyAt(bed, site, new Date(2025, 3, 1))[0]).toBe('l');
    expect(occupancyAt(bed, site, new Date(2025, 5, 15))[0]).toBe('b');
    expect(occupancyAt(bed, site, new Date(2025, 0, 15))[0]).toBe(null);
    expect(squareHistory(bed, site, 0, 0).map((x) => x.pl.id)).toEqual(['l', 'b']);
  });

  it('removed crops stop using water', () => {
    const bed = newBed({ plantings: [{ id: 't', plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 2025, plantedOn: '2025-05-01', removedOn: '2025-07-01' }] });
    expect(bedKc(bed, new Date(2025, 5, 20))).toBeGreaterThan(bedKc(bed, new Date(2025, 6, 10)));
  });
});

describe('rotation', () => {
  it('flags nightshades in the same squares within 3 years', () => {
    const bed = newBed({ plantings: [
      { id: 'old', plantId: 'potato', col: 1, row: 1, method: 'direct', season: 2024, plantedOn: '2024-04-01', removedOn: '2024-08-01' },
      { id: 'new', plantId: 'tomato', col: 1, row: 1, method: 'transplant', season: 2025 },
      { id: 'ok', plantId: 'tomato', col: 3, row: 3, method: 'transplant', season: 2025 },
    ] });
    const issues = rotationIssues(bed, site, 2025);
    expect(issues.map((i) => i.plantingId)).toEqual(['new']);
    expect(issues[0].message).toMatch(/2024/);
  });

  it('suggests a legume after a heavy feeder', () => {
    const tomato: BedPlanting = { id: 't', plantId: 'radish', col: 0, row: 0, method: 'direct', season: 2025 };
    const bed = newBed({ plantings: [tomato] });
    const sug = followOns(bed, site, tomato);
    expect(sug.length).toBeGreaterThan(3);
    expect(sug.every((s) => s.plant.id !== 'radish')).toBe(true);
    expect(sug[0].start >= plantingInterval(tomato, site).end).toBe(true);
  });

  it('migrates old plantings into seasons', () => {
    const g = sampleGarden(new Date(2025, 0, 10));
    const old = { ...g, beds: g.beds.map((b) => ({ ...b, plantings: b.plantings.map(({ season: _s, ...rest }) => ({ ...rest })) })) } as any;
    delete old.journal;
    const m = migrateGarden(old, new Date(2025, 0, 10));
    expect(m.journal).toEqual([]);
    expect(m.beds[0].plantings.find((p) => p.id === 'h1')!.season).toBe(2024);
    expect(m.beds[0].plantings.find((p) => p.id === 'p1')!.season).toBe(2025);
  });
});

import { soilAdvice, phAmendment, targetPh } from '../src/core/crops/soil.ts';
describe('soil', () => {
  it('recommends lime for acidic soil under brassicas', () => {
    const bed = newBed({ soil: 'loam', widthFt: 10, lengthFt: 10, plantings: [{ id: 'c', plantId: 'cabbage', col: 0, row: 0, method: 'transplant', season: 2025 }],
      soilTests: [{ date: '2024-10-01', ph: 5.4, n: 'low' }] });
    const a = soilAdvice(bed, site, 2025);
    expect(a.offPh.map((c) => c.id)).toEqual(['cabbage']);
    expect(a.amendment?.product).toBe('lime');
    expect(a.amendment!.lbTotal).toBeGreaterThan(5);
    expect(a.advice.some((x) => /Nitrogen/.test(x.message))).toBe(true);
  });
  it('sulfur lowers pH and ranges intersect', () => {
    expect(phAmendment(newBed({ soil: 'sand' }), 7.5, 6.5)?.product).toBe('sulfur');
    expect(targetPh([getPlant('tomato'), getPlant('carrot')])!.target).toBeCloseTo(6.4, 1);
  });
});

describe('placing from the Beds grid', () => {
  const squash = getPlant('winter-squash');
  it('uses the date shown to pick the window (fall lettuce when the grid shows summer)', () => {
    const r = scheduleNear(newBed(), site, getPlant('lettuce'), 'direct', 0, 0, 2025, new Date(2025, 6, 1));
    expect(r.ok && r.start.getMonth()).toBeGreaterThanOrEqual(7);
    if (r.ok) expect(r.earlierThanShown).toBeFalsy();
  });
  it('falls back to an earlier slot when nothing fits after the date shown', () => {
    // Grid left on Aug 30 (e.g. after queueing a fall crop): squash still goes in spring.
    const shown = new Date(2025, 7, 30);
    expect(scheduleSlot(newBed(), site, squash, 'transplant', 0, 0, 2025, { earliest: shown }).ok).toBe(false);
    const r = scheduleNear(newBed(), site, squash, 'transplant', 0, 0, 2025, shown, new Date(2025, 0, 10));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.start.getMonth()).toBeLessThan(6);
      expect(r.earlierThanShown).toBe(true);
    }
  });
  it('never goes before notBefore', () => {
    const r = scheduleNear(newBed(), site, squash, 'transplant', 0, 0, 2025, new Date(2025, 7, 30), new Date(2025, 6, 20));
    expect(r.ok).toBe(false);
  });
  it('moves a planting only into free squares that fit', () => {
    const a: BedPlanting = { id: 'a', plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 2025 };
    const b: BedPlanting = { id: 'b', plantId: 'pepper', col: 1, row: 0, method: 'transplant', season: 2025 };
    const z: BedPlanting = { id: 'z', plantId: 'winter-squash', col: 0, row: 1, method: 'transplant', season: 2025 };
    const bed = newBed({ widthFt: 4, lengthFt: 4, plantings: [a, b, z] });
    expect(canMoveTo(bed, site, a, 1, 0).ok).toBe(false); // pepper there all summer
    expect(canMoveTo(bed, site, a, 3, 3).ok).toBe(true);
    expect(canMoveTo(bed, site, z, 3, 2).ok).toBe(false); // 2×2 would hang off the bed
    expect(canMoveTo(bed, site, z, 2, 2).ok).toBe(true);
  });
});

describe('the season a view opens on', () => {
  // A long season: on Nov 9 the first frost (Nov 23) hasn't come, so the planning year is still 2026.
  const south = { ...site, lastFrost: '03-16', firstFrost: '11-23' };
  const nov9 = new Date(2026, 10, 9);
  const pl = (season: number, plantId = 'tomato'): BedPlanting => ({ id: `${plantId}${season}`, plantId, col: 0, row: 0, method: 'transplant', season });

  it('is the planning year for an empty garden or one planted this year', () => {
    expect(seasonToShow(south, nov9, [])).toBe(2026);
    expect(seasonToShow(south, nov9, [pl(2026), pl(2027)])).toBe(2026);
  });
  it('is next year once that is the only plan (drawn up in the fall, before the first frost)', () => {
    expect(seasonToShow(south, nov9, [pl(2027), pl(2028)])).toBe(2027);
    expect(seasonToShow(south, nov9, [pl(2025)])).toBe(2026); // an old season never wins
    expect(seasonToShow(south, nov9, [pl(2027, 'no-such-plant')])).toBe(2026);
  });
  it('falls back from an empty bed to the rest of the garden', () => {
    expect(seasonToShow(south, nov9, [], [pl(2027)])).toBe(2027);
    expect(seasonToShow(south, nov9, [], [pl(2026), pl(2027)])).toBe(2026);
    expect(seasonToShow(south, nov9, [pl(2026)], [pl(2027)])).toBe(2026); // the bed's own plan comes first
  });
  it('follows the planning year after the first frost', () => {
    expect(seasonToShow(south, new Date(2026, 10, 30), [pl(2026)])).toBe(2027);
  });
});
