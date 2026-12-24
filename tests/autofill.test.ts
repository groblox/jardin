import { describe, it, expect } from 'vitest';
import { applyPlan, canPlaceAnywhere, fillCandidates, planFill } from '../src/core/planning/autofill/plan.ts';
import { emptySquares, squaresFor, unitsFor, type FillBed, type FillOptions } from '../src/core/planning/autofill/model.ts';
import { bedWarnings, plantCount } from '../src/core/planning/bed.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { cellsOf } from '../src/core/planning/occupancy.ts';
import { scheduleSlot } from '../src/core/planning/slots.ts';
import { PLANTS, getPlant } from '../src/core/crops/plants.ts';
import type { Bed, BedPlanting } from '../src/core/model/types.ts';

// Last frost Mar 16, first frost Nov 23, north at the top of the map; planning 2027 from Nov 2026.
const site = { ...sampleGarden(new Date(2026, 10, 9)).site, lastFrost: '03-16', firstFrost: '11-23', northDeg: 0, lat: 35.8 };
const opts: FillOptions = { site, season: 2027, notBefore: new Date(2026, 10, 9) };
const sunny = () => 8;
const mk = (b: Partial<Bed> = {}, sunAt: FillBed['sunAt'] = sunny): FillBed => ({ bed: newBed({ widthFt: 4, lengthFt: 8, ...b }), sunAt });
const planted = (plantId: string, col: number, row: number, season = 2027): BedPlanting => ({ id: `p-${plantId}-${col}-${row}-${season}`, plantId, col, row, season, method: 'direct', plannedOn: `${season}-04-20` });
const cellKey = (c: number, r: number) => `${c},${r}`;

const cellsOfPlan = (plan: ReturnType<typeof planFill>, plantId?: string) =>
  plan.proposals.filter((p) => !plantId || p.planting.plantId === plantId).flatMap((p) => cellsOf(p.planting).map(([c, r]) => ({ c, r, bed: p.bedId })));

describe('auto-fill placement', () => {
  it('uses only empty squares, never overlaps, and stays inside the bed', () => {
    const fb = mk({ plantings: [planted('carrot', 0, 7), planted('carrot', 1, 7), planted('beet', 2, 7)] });
    const plan = planFill([fb], { picks: [{ plantId: 'tomato', plants: 4 }, { plantId: 'lettuce', plants: 8 }, { plantId: 'bean', plants: 18 }] }, opts);
    const taken = new Set(fb.bed.plantings.flatMap((p) => cellsOf(p).map(([c, r]) => cellKey(c, r))));
    const seen = new Set<string>();
    for (const { c, r } of cellsOfPlan(plan)) {
      expect(c >= 0 && c < 4 && r >= 0 && r < 8).toBe(true);
      expect(taken.has(cellKey(c, r))).toBe(false);
      expect(seen.has(cellKey(c, r))).toBe(false);
      seen.add(cellKey(c, r));
    }
    // every proposal is a date the scheduler itself would accept
    for (const p of plan.proposals) {
      const plant = getPlant(p.planting.plantId);
      const bed = { ...fb.bed, plantings: fb.bed.plantings };
      expect(scheduleSlot(bed, site, plant, p.planting.method, p.planting.col, p.planting.row, 2027, { earliest: opts.notBefore }).ok).toBe(true);
      expect(p.planting.season).toBe(2027);
      expect(p.planting.plannedOn! >= '2026-11-09').toBe(true);
    }
  });

  it('plants the quantities asked for, counting a part-filled square', () => {
    const plan = planFill([mk()], { picks: [{ plantId: 'tomato', plants: 4 }, { plantId: 'lettuce', plants: 6 }] }, { ...opts }, );
    const by = (id: string) => plan.crops.find((c) => c.plantId === id)!;
    expect(by('tomato')).toMatchObject({ wanted: 4, placed: 4, squares: 4 });
    expect(by('lettuce')).toMatchObject({ wanted: 6, placed: 6, squares: 2 });
    const lettuce = plan.proposals.filter((p) => p.planting.plantId === 'lettuce').map((p) => plantCount(p.planting, getPlant('lettuce'))).sort();
    expect(lettuce).toEqual([2, 4]);
    expect(plan.proposals.filter((p) => p.role === 'pick').reduce((n, p) => n + plantCount(p.planting, getPlant(p.planting.plantId)), 0)).toBe(10);
    expect(unitsFor(getPlant('lettuce'), 6)).toBe(2);
    expect(squaresFor(getPlant('pumpkin'), 1)).toBe(9);
  });

  it('puts tall crops on the north edge and low ones south of them', () => {
    const plan = planFill([mk()], { picks: [{ plantId: 'lettuce', plants: 12 }, { plantId: 'tomato', plants: 4 }], fillRest: false }, opts);
    const rows = (id: string) => cellsOfPlan(plan, id).map((x) => x.r);
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    expect(Math.max(...rows('tomato'))).toBeLessThanOrEqual(1); // top (north) rows
    expect(mean(rows('tomato'))).toBeLessThan(mean(rows('lettuce')));
    expect(plan.newWarnings.filter((w) => /will shade/.test(w.warning.message))).toEqual([]);
  });

  it('follows the compass: with north at the bottom of the map, tall crops go to the bottom', () => {
    const south = { ...site, northDeg: 180 };
    const plan = planFill([mk()], { picks: [{ plantId: 'tomato', plants: 4 }], fillRest: false }, { ...opts, site: south });
    expect(Math.min(...cellsOfPlan(plan, 'tomato').map((x) => x.r))).toBeGreaterThanOrEqual(6);
  });

  it('keeps sun-hungry crops out of squares that are too shady, and says why when nothing fits', () => {
    const half: FillBed['sunAt'] = (c) => (c < 2 ? 3 : 8);
    const plan = planFill([mk({}, half)], { picks: [{ plantId: 'tomato', plants: 8 }], fillRest: false }, opts);
    expect(cellsOfPlan(plan, 'tomato').every((x) => x.c >= 2)).toBe(true);

    const dim = planFill([mk({}, () => 3)], { picks: [{ plantId: 'tomato', plants: 2 }], fillRest: false }, opts);
    expect(dim.proposals).toHaveLength(0);
    expect(dim.crops[0].shortfall).toMatch(/6 h of sun/);
    expect(dim.crops[0].shortfall).toMatch(/best 3\.0 h/);
    const can = canPlaceAnywhere([mk({}, () => 3)], opts, 'tomato');
    expect(can.ok).toBe(false);
  });

  it('keeps poor companions from touching when there is room to avoid it', () => {
    const plan = planFill([mk({ lengthFt: 4 })], { picks: [{ plantId: 'tomato', plants: 3 }, { plantId: 'fennel', plants: 2 }], fillRest: false }, opts);
    expect(plan.crops.every((c) => c.placed === c.wanted)).toBe(true);
    expect(plan.newWarnings.filter((w) => /poor companions/.test(w.warning.message))).toEqual([]);
  });

  it('does not repeat a family where it grew within its rotation interval', () => {
    // Potatoes (nightshade) grew in the left two columns in 2026; tomatoes want 3 years between.
    const old = [0, 1].flatMap((c) => [0, 1, 2, 3, 4, 5, 6, 7].map((r) => planted('potato', c, r, 2026)));
    const plan = planFill([mk({ plantings: old })], { picks: [{ plantId: 'tomato', plants: 6 }], fillRest: false }, opts);
    expect(cellsOfPlan(plan, 'tomato').every((x) => x.c >= 2)).toBe(true);
    expect(plan.newWarnings.filter((w) => /grew here in/.test(w.warning.message))).toEqual([]);
  });

  it('still plants a pick in the least-bad square when only a rotation conflict is left, and flags it', () => {
    const old = [0, 1].flatMap((c) => [0, 1].map((r) => planted('potato', c, r, 2026)));
    const plan = planFill([mk({ widthFt: 2, lengthFt: 2, plantings: old })], { picks: [{ plantId: 'tomato', plants: 1 }], fillRest: false }, opts);
    expect(plan.proposals).toHaveLength(1);
    expect(plan.newWarnings.some((w) => /grew here in/.test(w.warning.message))).toBe(true);
  });

  it('never shades something already planned when another square will do, even beside a companion', () => {
    // Basil is a tomato's companion, and the top row is the tomatoes' favourite — but tomatoes south of
    // the basil would shade it. (Found by looking at a real plan: bonuses used to outweigh the penalty.)
    const fb = mk({ plantings: [planted('basil', 1, 0)] });
    const plan = planFill([fb], { picks: [{ plantId: 'tomato', plants: 6 }], fillRest: false }, opts);
    expect(plan.crops[0].placed).toBe(6);
    expect(plan.newWarnings.filter((w) => /will shade/.test(w.warning.message))).toEqual([]);
    expect(plan.newWarnings.filter((w) => w.warning.level === 'bad' || w.warning.level === 'warn')).toEqual([]);
  });

  it('keeps one crop together in a bed when two are equally good', () => {
    const plan = planFill([mk({ name: 'a', widthFt: 4, lengthFt: 4 }), mk({ name: 'b', widthFt: 4, lengthFt: 4 })], { picks: [{ plantId: 'tomato', plants: 4 }], fillRest: false }, opts);
    expect(new Set(plan.proposals.map((p) => p.bedId)).size).toBe(1);
  });

  it('reports a shortfall when the beds are too small', () => {
    const plan = planFill([mk({ widthFt: 2, lengthFt: 2 })], { picks: [{ plantId: 'tomato', plants: 10 }], fillRest: false }, opts);
    expect(plan.crops[0]).toMatchObject({ wanted: 10, placed: 4 });
    expect(plan.crops[0].shortfall).toMatch(/4 of 10 planted/);
    expect(plan.emptyLeft[plan.proposals[0].bedId]).toBe(0);
  });

  it('places a sprawling crop as one block', () => {
    const plan = planFill([mk({ widthFt: 4, lengthFt: 4 })], { picks: [{ plantId: 'pumpkin', plants: 1 }], fillRest: false }, opts);
    expect(plan.proposals).toHaveLength(1);
    expect(cellsOfPlan(plan)).toHaveLength(9);
  });

  it('puts a sun-hungry crop in the sunnier of two beds', () => {
    const shady = mk({ name: 'shady' }, () => 4);
    const bright = mk({ name: 'bright' }, () => 8);
    const plan = planFill([shady, bright], { picks: [{ plantId: 'tomato', plants: 4 }], fillRest: false }, opts);
    expect(cellsOfPlan(plan, 'tomato').every((x) => x.bed === bright.bed.id)).toBe(true);
  });

  it('does not touch plantings of other seasons, and works around this season’s', () => {
    const fb = mk({ plantings: [planted('garlic', 0, 0, 2026), planted('kale', 3, 0), planted('kale', 3, 1)] });
    const before = JSON.stringify(fb.bed);
    const plan = planFill([fb], { picks: [{ plantId: 'broccoli', plants: 3 }], fillRest: false }, opts);
    expect(JSON.stringify(fb.bed)).toBe(before); // the input is never mutated
    expect(emptySquares(fb.bed, 2027)).toBe(30);
    expect(cellsOfPlan(plan).some((x) => x.c === 3 && x.r <= 1)).toBe(false);
  });
});

describe('filling the rest', () => {
  it('fills the squares the picks leave with other crops, without disturbing the picks', () => {
    const fb = mk();
    const plan = planFill([fb], { picks: [{ plantId: 'tomato', plants: 4 }] }, opts);
    const picks = plan.proposals.filter((p) => p.role === 'pick');
    expect(picks).toHaveLength(4);
    const sug = plan.proposals.filter((p) => p.role === 'suggested');
    expect(plan.emptyLeft[fb.bed.id]).toBeLessThanOrEqual(2);
    expect(picks.length + sug.length + plan.emptyLeft[fb.bed.id]).toBe(32);
    const kinds = new Set(sug.map((p) => p.planting.plantId));
    expect(kinds.size).toBeGreaterThanOrEqual(4); // variety, not one crop everywhere
    for (const id of kinds) {
      const plant = getPlant(id);
      expect(plant.perennial).toBeFalsy();
      expect(['corn', 'sunflower', 'tomato']).not.toContain(id);
    }
    expect(plan.newWarnings.filter((w) => w.warning.level === 'bad')).toEqual([]);
    // No single filler crop takes more than about a sixth of the space that was left (28 squares).
    const most = Math.max(...[...kinds].map((id) => sug.filter((p) => p.planting.plantId === id).length));
    expect(most).toBeLessThanOrEqual(5);
  });

  it('takes Claude’s suggestions first, in order, with the numbers it gave', () => {
    const plan = planFill([mk()], {
      picks: [{ plantId: 'tomato', plants: 4 }],
      suggestions: [{ plantId: 'basil', plants: 4, reason: 'Great with tomato' }, { plantId: 'carrot', plants: 32, reason: 'Roots' }],
      fillRest: false,
    }, opts);
    expect(plan.crops.map((c) => c.plantId)).toEqual(['tomato', 'basil', 'carrot']);
    expect(plan.crops[1]).toMatchObject({ role: 'suggested', placed: 4, squares: 1, reason: 'Great with tomato' });
    expect(plan.crops[2].placed).toBe(32);
    const basil = plan.proposals.find((p) => p.planting.plantId === 'basil')!;
    expect(basil.near).toContain('Tomato'); // placed beside its companion
  });

  it('ignores suggestions that are picks already, perennials, or unknown', () => {
    const plan = planFill([mk()], {
      picks: [{ plantId: 'tomato', plants: 2 }],
      suggestions: [{ plantId: 'tomato', plants: 9 }, { plantId: 'rosemary', plants: 1 }, { plantId: 'nope', plants: 1 }, { plantId: 'lettuce', plants: 4 }],
      fillRest: false,
    }, opts);
    expect(plan.crops.map((c) => c.plantId)).toEqual(['tomato', 'lettuce']);
  });

  it('leaves squares empty, and says so, when nothing suitable fits', () => {
    const fb = mk({ widthFt: 2, lengthFt: 2 }, () => 1.5); // deep shade: nothing needs less than 3 h
    const plan = planFill([fb], { picks: [] }, opts);
    expect(plan.proposals).toHaveLength(0);
    expect(plan.emptyLeft[fb.bed.id]).toBe(4);
  });

  it('only offers fillers that can be placed', () => {
    const ids = fillCandidates([mk({}, () => 3.5)], opts);
    // Only the shade-tolerant greens need 3.5 h or less.
    expect(ids).toEqual(expect.arrayContaining(['spinach', 'arugula', 'leaf-lettuce']));
    for (const id of ids) expect(getPlant(id).minSunHours).toBeLessThanOrEqual(3.5);
    expect(ids).not.toContain('corn');
    expect(fillCandidates([mk()], opts, ['lettuce'])).not.toContain('lettuce');
  });
});

describe('applying a plan', () => {
  it('adds the plantings to the right beds in one step, minus any left out', () => {
    const g = sampleGarden(new Date(2026, 10, 9));
    const bed = newBed({ widthFt: 4, lengthFt: 4 });
    const garden = { ...g, beds: [bed] };
    const plan = planFill([{ bed, sunAt: sunny }], { picks: [{ plantId: 'tomato', plants: 3 }], fillRest: false }, { ...opts, site: g.site });
    const skip = new Set([plan.proposals[0].planting.id]);
    const out = applyPlan(garden, plan, skip);
    expect(out.beds[0].plantings).toHaveLength(2);
    expect(garden.beds[0].plantings).toHaveLength(0); // original untouched
    expect(applyPlan(garden, plan, new Set(plan.proposals.map((p) => p.planting.id)))).toBe(garden);
  });
});

describe('the catalogue, as a whole', () => {
  it('every crop that is not a perennial can be a pick in a roomy sunny bed (or says why not)', () => {
    const fb = mk({ widthFt: 8, lengthFt: 12 });
    for (const p of PLANTS) {
      const plan = planFill([fb], { picks: [{ plantId: p.id, plants: 1 }], fillRest: false }, opts);
      const c = plan.crops[0];
      expect(c.placed > 0 || !!c.shortfall).toBe(true);
    }
  });

  it('a full auto-fill of the plain bed leaves no "bad" check behind', () => {
    const fb = mk({ widthFt: 4, lengthFt: 8 });
    const plan = planFill([fb], { picks: [{ plantId: 'tomato', plants: 4 }, { plantId: 'pepper', plants: 3 }, { plantId: 'bean', plants: 18 }, { plantId: 'lettuce', plants: 8 }] }, opts);
    const after = { ...fb.bed, plantings: plan.proposals.map((p) => p.planting) };
    expect(bedWarnings(after, site, sunny, 2027).filter((w) => w.level === 'bad')).toEqual([]);
  });
});
