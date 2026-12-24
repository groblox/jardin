// Wave 3: sowings as a group (3.7), a square's season sequence (3.10), copying a season's plan forward (3.1),
// and counts set by hand for suggested and fall crops in Auto-fill (3.8).
import { describe, it, expect } from 'vitest';
import { copySeasonPlan } from '../src/core/planning/succession.ts';
import { plantingInterval, sowingOf, squareSequence } from '../src/core/planning/occupancy.ts';
import { rotationIssues } from '../src/core/planning/rotation.ts';
import { planFill } from '../src/core/planning/autofill/plan.ts';
import { type FillBed, type FillOptions } from '../src/core/planning/autofill/model.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import type { Bed, BedPlanting } from '../src/core/model/types.ts';

// Last frost Mar 16, first frost Nov 23; planning 2027 from Nov 2026.
const site = { ...sampleGarden(new Date(2026, 10, 9)).site, lastFrost: '03-16', firstFrost: '11-23', northDeg: 0, lat: 33.4 };
const pl = (id: string, plantId: string, col: number, row: number, over: Partial<BedPlanting> = {}): BedPlanting => ({ id, plantId, col, row, season: 2027, method: 'direct', plannedOn: '2027-04-01', ...over });
const bedOf = (plantings: BedPlanting[], over: Partial<Bed> = {}): Bed => newBed({ widthFt: 4, lengthFt: 8, plantings, ...over });
const ids = () => {
  let n = 0;
  return () => `new-${++n}`;
};

describe('sowingOf', () => {
  const bed = bedOf([
    pl('a', 'carrot', 0, 0), pl('b', 'carrot', 1, 0), pl('c', 'carrot', 2, 0),
    pl('later', 'carrot', 3, 0, { plannedOn: '2027-04-15' }),
    pl('beet', 'beet', 0, 1),
    pl('other-year', 'carrot', 0, 2, { season: 2028, plannedOn: '2028-04-01' }),
    pl('transplant', 'carrot', 1, 2, { method: 'transplant' }),
  ]);
  it('groups the same crop, season, method and start day, in grid order', () => {
    expect(sowingOf(bed, site, bed.plantings[1]).map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });
  it('a different day, crop, season or method is its own sowing', () => {
    for (const id of ['later', 'beet', 'other-year', 'transplant']) expect(sowingOf(bed, site, bed.plantings.find((p) => p.id === id)!).map((p) => p.id)).toEqual([id]);
  });
  it('a square planted on another day leaves the group; one planted on the planned day stays', () => {
    const late = bedOf([pl('a', 'carrot', 0, 0), pl('b', 'carrot', 1, 0, { plantedOn: '2027-04-06' }), pl('c', 'carrot', 2, 0, { plantedOn: '2027-04-01' })]);
    expect(sowingOf(late, site, late.plantings[0]).map((p) => p.id)).toEqual(['a', 'c']);
    expect(sowingOf(late, site, late.plantings[1]).map((p) => p.id)).toEqual(['b']);
  });
  it('pulled squares are not grouped with ones still growing', () => {
    const b = bedOf([pl('a', 'carrot', 0, 0, { plantedOn: '2027-04-01' }), pl('b', 'carrot', 1, 0, { plantedOn: '2027-04-01', removedOn: '2027-06-01' })]);
    expect(sowingOf(b, site, b.plantings[0]).map((p) => p.id)).toEqual(['a']);
  });
});

describe('squareSequence', () => {
  it('lists one season\'s crops in a square in the order they go in', () => {
    const bed = bedOf([
      pl('fall', 'spinach', 0, 0, { plannedOn: '2027-09-20' }),
      pl('spring', 'radish', 0, 0, { plannedOn: '2027-03-01' }),
      pl('summer', 'bean', 0, 0, { plannedOn: '2027-05-01' }),
      pl('next-year', 'radish', 0, 0, { season: 2028, plannedOn: '2028-03-01' }),
      pl('elsewhere', 'radish', 1, 0),
    ]);
    expect(squareSequence(bed, site, 0, 0, 2027).map((x) => x.pl.id)).toEqual(['spring', 'summer', 'fall']);
    expect(squareSequence(bed, site, 3, 3, 2027)).toEqual([]);
  });
});

describe('copySeasonPlan', () => {
  it('redraws the plan a year on: same crops, squares, days and counts, nothing marked planted', () => {
    const bed = bedOf([
      pl('a', 'lettuce', 0, 0, { plannedOn: '2027-03-10', plantedOn: '2027-03-14', removedOn: '2027-05-20', count: 2 }),
      pl('b', 'tomato', 1, 0, { method: 'transplant', bought: true, plannedOn: '2027-04-05', sownIndoorsOn: '2027-02-01' }),
    ]);
    const res = copySeasonPlan(bed, site, 2027, 2028, ids());
    expect(res.skipped).toBe(0);
    expect(res.plantings).toEqual([
      { id: 'new-1', plantId: 'lettuce', col: 0, row: 0, season: 2028, method: 'direct', plannedOn: '2028-03-10', count: 2 },
      { id: 'new-2', plantId: 'tomato', col: 1, row: 0, season: 2028, method: 'transplant', plannedOn: '2028-04-05', bought: true },
    ]);
  });

  it('works backwards too (start this season from last year\'s), and copies nothing onto itself', () => {
    const bed = bedOf([pl('a', 'bean', 0, 0, { season: 2026, plannedOn: '2026-05-01' })]);
    expect(copySeasonPlan(bed, site, 2026, 2027, ids()).plantings.map((p) => p.plannedOn)).toEqual(['2027-05-01']);
    expect(copySeasonPlan(bed, site, 2026, 2026, ids()).plantings).toEqual([]);
  });

  it('leaves out perennials, squares already taken in the target season, and plantings outside the bed', () => {
    const bed = bedOf([
      pl('asp', 'asparagus', 0, 0),
      pl('bean', 'bean', 1, 0, { plannedOn: '2027-05-01' }),
      pl('taken', 'beet', 2, 0, { plannedOn: '2027-04-01' }),
      pl('there', 'carrot', 2, 0, { season: 2028, plannedOn: '2028-04-01' }),
      pl('outside', 'beet', 9, 0),
    ]);
    const res = copySeasonPlan(bed, site, 2027, 2028, ids());
    expect(res.plantings.map((p) => p.plantId)).toEqual(['bean']);
    expect(res.skipped).toBe(2);
  });

  it('a crop that overwinters into the target season blocks its own copy only while it is still there', () => {
    // Fall spinach sown Oct 2027 is in the square into 2028; a copy of spring radish (March) would land on it.
    const bed = bedOf([pl('radish', 'radish', 0, 0, { plannedOn: '2027-03-01' }), pl('spinach', 'spinach', 0, 0, { plannedOn: '2027-10-25' })]);
    const end = plantingInterval(bed.plantings[1], site).end;
    const res = copySeasonPlan(bed, site, 2027, 2028, ids());
    const radish = res.plantings.find((p) => p.plantId === 'radish');
    expect(!!radish).toBe(new Date(2028, 2, 1) >= end);
    expect(res.plantings.length + res.skipped).toBe(2);
  });

  it('counts the copies the rotation check would flag, by family', () => {
    const bed = bedOf([pl('t1', 'tomato', 0, 0, { method: 'transplant', plannedOn: '2027-04-05' }), pl('t2', 'pepper', 1, 0, { method: 'transplant', plannedOn: '2027-04-10' }), pl('l', 'lettuce', 2, 0, { plannedOn: '2027-03-10' })]);
    const res = copySeasonPlan(bed, site, 2027, 2028, ids());
    expect(res.plantings).toHaveLength(3);
    // Nightshades want 3 years between; lettuce-family crops only one, so last year's lettuce is fine.
    expect(res.repeatCount).toBe(2);
    expect(res.repeats).toEqual([{ family: 'Solanaceae', label: 'nightshades', years: 3, n: 2 }]);
    // The same answer the Beds page gives once the copies are in.
    const after = { ...bed, plantings: [...bed.plantings, ...res.plantings] };
    expect(rotationIssues(after, site, 2028).filter((i) => i.level === 'warn')).toHaveLength(2);
  });
});

describe('Auto-fill counts set in the review (FillRequest.amounts)', () => {
  const opts: FillOptions = { site, season: 2027, notBefore: new Date(2026, 10, 9) };
  const mk = (b: Partial<Bed> = {}): FillBed => ({ bed: newBed({ widthFt: 4, lengthFt: 8, ...b }), sunAt: () => 8 });
  const req = { picks: [{ plantId: 'tomato', plants: 2 }] };

  it('a suggested crop gets the number set, and the filler never adds to it', () => {
    const base = planFill([mk()], req, opts);
    const crop = base.crops.find((c) => c.role === 'suggested' && c.placed > 0)!;
    expect(crop).toBeTruthy();
    for (const want of [1, crop.placed + 3]) {
      const plan = planFill([mk()], { ...req, amounts: { [`suggested:${crop.plantId}`]: want } }, opts);
      const now = plan.crops.filter((c) => c.plantId === crop.plantId && c.role === 'suggested');
      expect(now).toHaveLength(1);
      expect(now[0].wanted).toBe(want);
      expect(now[0].placed).toBe(want);
    }
    // The gardener's own picks are untouched by it.
    const plan = planFill([mk()], { ...req, amounts: { [`suggested:${crop.plantId}`]: 1 } }, opts);
    expect(plan.crops.find((c) => c.role === 'pick')).toMatchObject({ plantId: 'tomato', placed: 2 });
  });

  it('a fall crop gets the number set', () => {
    // A bed full of spring radishes that are out long before fall.
    const full: BedPlanting[] = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 4; c++) full.push(pl(`r-${c}-${r}`, 'radish', c, r, { plannedOn: '2027-03-01' }));
    const fb = () => mk({ plantings: full });
    const base = planFill([fb()], { picks: [], fillRest: false, followOn: true }, opts);
    const crop = base.crops.find((c) => c.role === 'follow' && c.placed > 0)!;
    expect(crop).toBeTruthy();
    const plan = planFill([fb()], { picks: [], fillRest: false, followOn: true, amounts: { [`follow:${crop.plantId}`]: 1 } }, opts);
    const now = plan.crops.filter((c) => c.plantId === crop.plantId && c.role === 'follow');
    expect(now).toHaveLength(1);
    expect(now[0].placed).toBe(1);
    // Fall crops still only go where a crop was this season, and never overlap each other.
    const seen = new Set<string>();
    for (const p of plan.proposals) {
      const k = `${p.planting.col},${p.planting.row}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
      expect(p.role).toBe('follow');
    }
  });

  it('ignores counts for crops it would never place and nonsense numbers', () => {
    const base = planFill([mk()], req, opts);
    const plan = planFill([mk()], { ...req, amounts: { 'suggested:no-such-crop': 4, 'suggested:tomato': 9, 'follow:lettuce': Number.NaN, 'pick:tomato': 7 } }, opts);
    expect(plan.crops.map((c) => `${c.role}:${c.plantId}:${c.placed}`)).toEqual(base.crops.map((c) => `${c.role}:${c.plantId}:${c.placed}`));
  });
});
