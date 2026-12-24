// Wave 5: early-spring cool crops before summer plantings in Auto-fill (3.9),
// out-of-season plant health outlook (5.5), and rain-fed stress days in season simulation (8.5).
import { describe, it, expect } from 'vitest';
import { firstSpringEnd, isEarlySpring, springRoom } from '../src/core/planning/autofill/shoulders.ts';
import { planFill } from '../src/core/planning/autofill/plan.ts';
import { type FillBed, type FillOptions } from '../src/core/planning/autofill/model.ts';
import { plannedHealth } from '../src/core/care/outlook.ts';
import { simulateSeason } from '../src/core/planning/simulate.ts';
import { cellsOf, plantingInterval } from '../src/core/planning/occupancy.ts';
import { getPlant } from '../src/core/crops/plants.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { addDays, fToC, isoDate } from '../src/core/shared/util.ts';
import type { Bed, BedPlanting, DailyWeather, Garden } from '../src/core/model/types.ts';

const base = sampleGarden(new Date(2026, 10, 9));
const site = { ...base.site, lastFrost: '03-16', firstFrost: '11-23', northDeg: 0, lat: 35.8 };
const opts: FillOptions = { site, season: 2027, notBefore: new Date(2026, 10, 9) };
const mk = (b: Partial<Bed> = {}): FillBed => ({ bed: newBed({ widthFt: 4, lengthFt: 4, ...b }), sunAt: () => 8 });
const pl = (id: string, plantId: string, col: number, row: number, over: Partial<BedPlanting> = {}): BedPlanting => ({
  id, plantId, col, row, season: 2027, method: 'transplant', plannedOn: '2027-04-20', ...over,
});

describe('early-spring cool crops before summer plantings (3.9)', () => {
  it('identifies fast spring crops and when the earliest one clears the square', () => {
    expect(isEarlySpring(getPlant('radish'))).toBe(true);
    expect(isEarlySpring(getPlant('spinach'))).toBe(true);
    expect(isEarlySpring(getPlant('arugula'))).toBe(true);
    expect(isEarlySpring(getPlant('tomato'))).toBe(false);
    expect(isEarlySpring(getPlant('brussels-sprouts'))).toBe(false);
    const earliest = firstSpringEnd(site, 2027, opts.notBefore);
    // With last frost Mar 16, spring radishes sown in mid-February finish before April.
    expect(isoDate(earliest) <= '2027-04-05').toBe(true);
  });

  it('slots early-spring crops ahead of warm-season plantings without overlapping or repeating a family', () => {
    const summerBed = mk({
      plantings: [
        pl('t1', 'tomato', 0, 0), pl('t2', 'tomato', 1, 0), pl('t3', 'pepper', 2, 0), pl('t4', 'eggplant', 3, 0),
        pl('b1', 'cowpea', 0, 1, { method: 'direct', plannedOn: '2027-04-25' }),
        pl('b2', 'okra', 1, 1, { method: 'direct', plannedOn: '2027-04-25' }),
      ],
    });
    expect(springRoom(summerBed.bed, opts)).toBe(6);

    const off = planFill([summerBed], { picks: [], fillRest: false }, opts);
    expect(off.proposals.filter((p) => p.role === 'before')).toHaveLength(0);

    const on = planFill([summerBed], { picks: [], fillRest: false, beforeOn: true }, opts);
    const before = on.proposals.filter((p) => p.role === 'before');
    expect(before.length).toBeGreaterThan(0);

    const all = [...summerBed.bed.plantings, ...on.proposals.map((p) => p.planting)];
    for (const p of before) {
      const plant = getPlant(p.planting.plantId);
      expect(isEarlySpring(plant)).toBe(true);
      const iv = plantingInterval(p.planting, site);
      expect(p.before?.length).toBeGreaterThan(0);
      for (const [c, r] of cellsOf(p.planting)) {
        const later = summerBed.bed.plantings.filter((o) => cellsOf(o).some(([cc, rr]) => cc === c && rr === r));
        expect(later.length).toBeGreaterThan(0);
        for (const o of later) {
          const oiv = plantingInterval(o, site);
          // Finishes (harvest + cleanup) on or before the summer crop goes in, and never the same family.
          expect(iv.end <= oiv.start).toBe(true);
          expect(getPlant(o.plantId).family).not.toBe(plant.family);
        }
      }
    }
    // No time overlap anywhere in the bed, even when combined with fall crops.
    const both = planFill([summerBed], { picks: [], fillRest: false, beforeOn: true, followOn: true }, opts);
    expect(both.proposals.some((p) => p.role === 'before')).toBe(true);
    expect(both.proposals.some((p) => p.role === 'follow')).toBe(true);
    const combined = [...summerBed.bed.plantings, ...both.proposals.map((p) => p.planting)];
    for (let i = 0; i < combined.length; i++)
      for (let j = i + 1; j < combined.length; j++) {
        const shares = cellsOf(combined[i]).some(([c, r]) => cellsOf(combined[j]).some(([c2, r2]) => c === c2 && r === r2));
        if (!shares) continue;
        const a = plantingInterval(combined[i], site);
        const b = plantingInterval(combined[j], site);
        expect(a.end <= b.start || b.end <= a.start).toBe(true);
      }
    expect(all.length).toBeGreaterThan(summerBed.bed.plantings.length);
  });

  it('honours hand-set counts for early-spring crops in the review', () => {
    const summerBed = mk({
      plantings: [pl('t1', 'tomato', 0, 0), pl('t2', 'tomato', 1, 0), pl('t3', 'tomato', 2, 0), pl('t4', 'tomato', 3, 0)],
    });
    const plan = planFill([summerBed], { picks: [], fillRest: false, beforeOn: true, amounts: { 'before:radish': 16 } }, opts);
    const radish = plan.crops.find((c) => c.role === 'before' && c.plantId === 'radish')!;
    expect(radish).toBeTruthy();
    expect(radish.wanted).toBe(16);
    expect(radish.placed).toBe(16);
    expect(radish.reason).toMatch(/^Before Tomato/);
  });
});

describe('plannedHealth (out-of-season outlook, 5.5)', () => {
  it('shows the upcoming season’s pests (with typical dates from weather normals) and diseases when current season is empty', () => {
    const garden: Garden = {
      ...base, site,
      beds: [newBed({
        plantings: [
          pl('t', 'tomato', 0, 0),
          pl('z', 'zucchini', 1, 0),
          pl('k', 'kale', 2, 0, { method: 'direct', plannedOn: '2027-03-01' }),
        ],
      })],
    };
    const normals: DailyWeather[] = Array.from({ length: 240 }, (_, i) => ({
      date: isoDate(addDays(new Date(2026, 0, 1, 12), i)),
      tMaxC: fToC(76),
      tMinC: fToC(56),
      precipMm: 0,
      et0Mm: 3,
      forecast: false,
    }));
    const guide = plannedHealth(garden, new Date(2026, 10, 16, 12), normals);
    expect(guide.season).toBe(2027);
    expect(guide.crops).toEqual(['tomato', 'zucchini', 'kale']);
    expect(guide.pests.map((p) => p.id)).toEqual(expect.arrayContaining(['cabbage-maggot', 'colorado-potato-beetle', 'squash-vine-borer']));
    for (const p of guide.pests) {
      expect(p.typicalDate).toMatch(/^2027-/);
      expect(p.prevention.length).toBeGreaterThan(10);
    }
    // Sorted in chronological order of arrival.
    const dates = guide.pests.map((p) => p.typicalDate!);
    expect([...dates].sort()).toEqual(dates);
    expect(guide.diseases.map((d) => d.id)).toEqual(expect.arrayContaining(['late-blight', 'tomcast', 'powdery-mildew', 'blossom-drop']));
  });
});

describe('simulateSeason stressDays (8.5)', () => {
  it('counts rain-fed water-stress days separately from automatic irrigation events', () => {
    const garden: Garden = {
      ...base, site,
      beds: [newBed({ plantings: [pl('t', 'tomato', 0, 0, { season: 2025, plannedOn: '2025-04-15' })] })],
    };
    // 120 hot, bone-dry days: auto-irrigation refills periodically, while an unirrigated bed stays stressed most days.
    const dryDays: DailyWeather[] = Array.from({ length: 120 }, (_, i) => ({
      date: isoDate(addDays(new Date(2025, 3, 1, 12), i)),
      tMaxC: 30,
      tMinC: 18,
      precipMm: 0,
      et0Mm: 5,
      forecast: false,
    }));
    const sim = simulateSeason(garden, garden.beds[0], dryDays, 2025, 2025);
    expect(sim.irrigationEvents).toBeGreaterThan(0);
    expect(sim.stressDays).toBeGreaterThan(sim.irrigationEvents);
  });
});
