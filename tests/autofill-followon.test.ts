import { describe, it, expect } from 'vitest';
import { followRoom, isFollowOn, lastFallStart } from '../src/core/planning/autofill/shoulders.ts';
import { planFill } from '../src/core/planning/autofill/plan.ts';
import { type FillBed, type FillOptions, type FillPlan } from '../src/core/planning/autofill/model.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { cellsOf, plantingInterval } from '../src/core/planning/occupancy.ts';
import { scheduleSlot } from '../src/core/planning/slots.ts';
import { plantTimeline, seasonFor } from '../src/core/planning/schedule.ts';
import { PLANTS, PLANT_BY_ID, getPlant } from '../src/core/crops/plants.ts';
import { addDays, isoDate } from '../src/core/shared/util.ts';
import type { Bed, BedPlanting } from '../src/core/model/types.ts';

// Last frost Mar 16, first frost Nov 23 (Alabama-like); planning 2027 from Nov 2026.
const site = { ...sampleGarden(new Date(2026, 10, 9)).site, lastFrost: '03-16', firstFrost: '11-23', northDeg: 0, lat: 33.4 };
const opts: FillOptions = { site, season: 2027, notBefore: new Date(2026, 10, 9) };
const sunny = () => 8;
const mk = (b: Partial<Bed> = {}): FillBed => ({ bed: newBed({ widthFt: 4, lengthFt: 8, ...b }), sunAt: sunny });
const summer = [
  { plantId: 'tomato', plants: 4 }, { plantId: 'pepper', plants: 4 }, { plantId: 'eggplant', plants: 2 },
  { plantId: 'bean', plants: 18 }, { plantId: 'cucumber', plants: 4 }, { plantId: 'kale', plants: 4 }, { plantId: 'cabbage', plants: 4 },
];
const handPlanted = (plantId: string, col: number, row: number, plannedOn = '2027-04-10', method: BedPlanting['method'] = 'transplant'): BedPlanting => ({ id: `h-${plantId}-${col}-${row}`, plantId, col, row, season: 2027, method, plannedOn });
const withPlan = (bed: Bed, plan: FillPlan): Bed => ({ ...bed, plantings: [...bed.plantings, ...plan.proposals.map((p) => p.planting)] });
const follows = (plan: FillPlan) => plan.proposals.filter((p) => p.role === 'follow');
const tuple = (p: { planting: BedPlanting }) => `${p.planting.plantId}@${p.planting.col},${p.planting.row}:${p.planting.plannedOn}`;

/** Pairs of plantings sharing a square at the same time. */
function timeOverlaps(bed: Bed): number {
  const byCell = new Map<string, { start: Date; end: Date }[]>();
  for (const pl of bed.plantings) {
    const iv = plantingInterval(pl, site);
    for (const [c, r] of cellsOf(pl)) byCell.set(`${c},${r}`, [...(byCell.get(`${c},${r}`) ?? []), iv]);
  }
  let n = 0;
  for (const ivs of byCell.values()) for (let i = 0; i < ivs.length; i++) for (let j = i + 1; j < ivs.length; j++) if (ivs[i].start < ivs[j].end && ivs[j].start < ivs[i].end) n++;
  return n;
}

describe('auto-fill: fall crops after summer crops', () => {
  it('is opt-in, and leaves everything else in the plan exactly as it was', () => {
    const fb = mk();
    const off = planFill([fb], { picks: summer }, opts);
    const on = planFill([fb], { picks: summer, followOn: true }, opts); // same bed: planning never changes it
    expect(follows(off)).toHaveLength(0);
    expect(follows(on).length).toBeGreaterThan(0);
    // the picks, suggestions and filler are decided first and don't move
    expect(on.proposals.filter((p) => p.role !== 'follow').map(tuple)).toEqual(off.proposals.map(tuple));
    expect(on.emptyLeft).toEqual(off.emptyLeft);
  });

  it('puts cool-season crops in the squares after the summer crop is out, inside their fall sowing window', () => {
    const fb = mk();
    const plan = planFill([fb], { picks: summer, followOn: true }, opts);
    const fall = follows(plan);
    expect(fall.length).toBeGreaterThan(10);
    const season = seasonFor(site, 2027);
    const bed = withPlan(fb.bed, plan);
    for (const p of fall) {
      const plant = getPlant(p.planting.plantId);
      expect(isFollowOn(plant)).toBe(true);
      expect(plant.season).toBe('cool');
      expect(p.planting.season).toBe(2027);
      const sow = plantTimeline(plant, season).fallSow!;
      const start = plantingInterval(p.planting, site).start;
      expect(start >= addDays(sow, -7) && start <= addDays(sow, 14)).toBe(true); // a fall sowing, never a spring or summer one
      expect(start >= opts.notBefore!).toBe(true);
      // it follows something: every square it takes had a crop earlier this season
      for (const [c, r] of cellsOf(p.planting)) {
        const before = bed.plantings.filter((o) => o.id !== p.planting.id && o.season === 2027 && cellsOf(o).some(([cc, rr]) => cc === c && rr === r) && plantingInterval(o, site).start < start);
        expect(before.length).toBeGreaterThan(0);
      }
      expect(p.after?.length).toBeGreaterThan(0);
    }
    // ... and the squares are never double-booked at the same time
    expect(timeOverlaps(bed)).toBe(0);
  });

  it('plans a FALL crop even where a short spring crop is out early: nothing is squeezed in before the fall window', () => {
    // Lettuce sown in February is out by about the end of April; a spring window is still open then for
    // scallions, carrots and so on, which is not what "after the summer crop" means.
    const plantings: BedPlanting[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) plantings.push(handPlanted('lettuce', c, r, '2027-02-10', 'direct'));
    const fb = mk({ widthFt: 3, lengthFt: 3, plantings });
    const out = plantingInterval(plantings[0], site).end;
    expect(out < new Date(2027, 5, 1)).toBe(true); // really is out before June
    const plan = planFill([fb], { picks: [], fillRest: false, followOn: true }, opts);
    const season = seasonFor(site, 2027);
    expect(follows(plan).length).toBeGreaterThan(0);
    for (const p of follows(plan)) {
      const sow = plantTimeline(getPlant(p.planting.plantId), season).fallSow!;
      expect(plantingInterval(p.planting, site).start >= addDays(sow, -7)).toBe(true);
      expect(plantingInterval(p.planting, site).start > new Date(2027, 6, 1)).toBe(true); // July or later
    }
  });

  it('never repeats a family in the same squares, and never adds to what was picked', () => {
    const fb = mk();
    const plan = planFill([fb], { picks: summer, followOn: true }, opts);
    const bed = withPlan(fb.bed, plan);
    const picked = new Set(summer.map((w) => w.plantId));
    for (const p of follows(plan)) {
      expect(picked.has(p.planting.plantId)).toBe(false);
      const family = getPlant(p.planting.plantId).family;
      for (const [c, r] of cellsOf(p.planting))
        for (const o of bed.plantings)
          if (o.id !== p.planting.id && o.season === 2027 && cellsOf(o).some(([cc, rr]) => cc === c && rr === r)) expect(getPlant(o.plantId).family).not.toBe(family);
    }
  });

  it('is a slot the scheduler itself would accept, and raises no new checks on the Beds page', () => {
    const fb = mk();
    const plan = planFill([fb], { picks: summer, followOn: true }, opts);
    const bed = withPlan(fb.bed, plan);
    for (const p of follows(plan)) {
      const res = scheduleSlot(bed, site, getPlant(p.planting.plantId), p.planting.method, p.planting.col, p.planting.row, 2027, { earliest: plantingInterval(p.planting, site).start, ignoreId: p.planting.id });
      expect(res.ok).toBe(true);
      if (res.ok) expect(isoDate(res.start)).toBe(p.planting.plannedOn);
    }
    expect(plan.newWarnings.filter((w) => w.warning.level !== 'info')).toEqual([]);
  });

  it('chooses several crops rather than one, and prefers light feeders and legumes after heavy ones', () => {
    const plan = planFill([mk()], { picks: summer, followOn: true }, opts);
    const crops = plan.crops.filter((c) => c.role === 'follow');
    expect(crops.length).toBeGreaterThanOrEqual(3);
    const squares = crops.reduce((n, c) => n + c.squares, 0);
    for (const c of crops) expect(c.squares).toBeLessThanOrEqual(squares / 2);
    for (const c of crops) {
      expect(c.reason).toMatch(/^After /);
      expect(c.placed).toBe(c.squares * getPlant(c.plantId).perSquare);
    }
    // peas (a legume) are 6 ft tall: they take the shadow-side edge, where the tall summer crops were
    const peas = follows(plan).filter((p) => p.planting.plantId === 'pea');
    if (peas.length) expect(Math.min(...peas.map((p) => p.planting.row))).toBeLessThanOrEqual(1);
  });

  it('works on a bed with no empty squares at all, with nothing picked', () => {
    const plantings: BedPlanting[] = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) plantings.push(handPlanted(['tomato', 'pepper', 'eggplant', 'cherry-tomato'][(r + c) % 4], c, r));
    const fb = mk({ widthFt: 4, lengthFt: 4, plantings });
    expect(followRoom(fb.bed, opts)).toBe(16);
    const plan = planFill([fb], { picks: [], fillRest: false, followOn: true }, opts);
    expect(plan.proposals.length).toBeGreaterThan(0);
    expect(plan.proposals.every((p) => p.role === 'follow')).toBe(true);
    expect(timeOverlaps(withPlan(fb.bed, plan))).toBe(0);
    // nothing nightshade after nightshade
    expect(plan.proposals.every((p) => getPlant(p.planting.plantId).family !== 'Solanaceae')).toBe(true);
  });

  it('leaves squares alone when their crop comes out too late for any fall sowing', () => {
    const lateOut = mk({ widthFt: 3, lengthFt: 3, plantings: [handPlanted('pumpkin', 0, 0, '2027-07-20', 'direct')] });
    expect(followRoom(lateOut.bed, opts)).toBe(0);
    expect(follows(planFill([lateOut], { picks: [], fillRest: false, followOn: true }, opts))).toHaveLength(0);
    // a perennial never comes out
    const perennial = mk({ widthFt: 2, lengthFt: 2, plantings: [handPlanted('asparagus', 0, 0, '2027-03-20', 'direct')] });
    expect(followRoom(perennial.bed, opts)).toBe(0);
    // squares with nothing in them aren't "follow" squares either (the filler handles those)
    expect(followRoom(mk().bed, opts)).toBe(0);
  });

  it('does not stack a second fall crop onto a square that already has one planned', () => {
    const fb = mk({ widthFt: 2, lengthFt: 2, plantings: [handPlanted('tomato', 0, 0), handPlanted('tomato', 1, 0), handPlanted('tomato', 0, 1), handPlanted('tomato', 1, 1)] });
    const first = planFill([fb], { picks: [], fillRest: false, followOn: true }, opts);
    expect(follows(first).length).toBe(4);
    const filled = withPlan(fb.bed, first);
    expect(followRoom(filled, opts)).toBe(0); // their end dates are past the last fall sowing now
    const again = planFill([{ bed: filled, sunAt: sunny }], { picks: [], fillRest: false, followOn: true }, opts);
    expect(follows(again)).toHaveLength(0);
  });

  it('spreads across several beds and keeps each proposal inside its own bed', () => {
    const a = mk({ id: 'bed-a', name: 'A' });
    const b = mk({ id: 'bed-b', name: 'B', widthFt: 3, lengthFt: 5 });
    const plan = planFill([a, b], { picks: summer, followOn: true }, opts);
    const fall = follows(plan);
    expect(new Set(fall.map((p) => p.bedId))).toEqual(new Set(['bed-a', 'bed-b']));
    for (const p of fall) {
      const bed = p.bedId === 'bed-a' ? a.bed : b.bed;
      for (const [c, r] of cellsOf(p.planting)) expect(c >= 0 && c < bed.widthFt && r >= 0 && r < bed.lengthFt).toBe(true);
    }
    expect(timeOverlaps(withPlan(a.bed, { ...plan, proposals: plan.proposals.filter((p) => p.bedId === 'bed-a') }))).toBe(0);
    expect(timeOverlaps(withPlan(b.bed, { ...plan, proposals: plan.proposals.filter((p) => p.bedId === 'bed-b') }))).toBe(0);
  });

  it('knows which crops count, and when the last fall sowing closes', () => {
    expect(isFollowOn(getPlant('lettuce'))).toBe(true);
    expect(isFollowOn(getPlant('kale'))).toBe(true);
    expect(isFollowOn(getPlant('tomato'))).toBe(false); // warm season
    expect(isFollowOn(getPlant('garlic'))).toBe(false); // would hold its square until next June
    expect(isFollowOn(getPlant('onion'))).toBe(false); // no fall sowing
    const season = seasonFor(site, 2027);
    const ends = PLANTS.filter(isFollowOn).map((p) => addDays(plantTimeline(p, season).fallSow!, 14).getTime());
    expect(lastFallStart(site, 2027).getTime()).toBe(Math.max(...ends));
  });

  it('plans a 20 × 40 ft bed in reasonable time', () => {
    const big = mk({ widthFt: 20, lengthFt: 40 });
    const picks = ['tomato', 'pepper', 'eggplant', 'bean', 'cucumber', 'zucchini', 'okra', 'corn', 'cherry-tomato', 'basil'].map((plantId) => ({ plantId, plants: 40 }));
    const t0 = performance.now();
    const plan = planFill([big], { picks, followOn: true }, opts);
    const ms = performance.now() - t0;
    expect(follows(plan).length).toBeGreaterThan(100);
    expect(timeOverlaps(withPlan(big.bed, plan))).toBe(0);
    expect(ms).toBeLessThan(15000); // about 2–3 s on a laptop
  }, 40000);

  it('has a catalogue that can fill the gap: several fall crops from different families', () => {
    const fam = new Set(PLANTS.filter(isFollowOn).map((p) => p.family));
    expect(fam.size).toBeGreaterThanOrEqual(5);
    expect(PLANT_BY_ID.pea.feeder).toBe('fixer');
  });
});
