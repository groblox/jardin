// Auto-fill: choosing the best squares for one crop, and saying why when there are none.
import { type Ctx, type Tally, type Eval, evaluate, newTally, type Occ } from './evaluate.ts';
import { type FillOptions, type Proposal, type Wanted, type CropResult, unitsFor, plantsPerUnit } from './model.ts';
import type { BedPlanting } from '../../model/types.ts';
import { PLANT_BY_ID, ROTATION_YEARS, type PlantType } from '../../crops/plants.ts';
import { cellsOf, plantingInterval } from '../occupancy.ts';
import { plantingHow } from '../seedstart.ts';
import { isoDate, uid } from '../../shared/util.ts';

/** A square a crop could still go in (early-spring or follow-on pass). */
export interface Anchor {
  x: Ctx;
  c: number;
  r: number;
}

/**
 * The best square for `plant`. In the early-spring and follow-on passes `anchors` may be given: the squares
 * the crop was found able to take. Planting only ever takes room away, so a square that fails now never works
 * again; failures are dropped from the list as it is walked and later calls get cheaper.
 */
export function best(xs: Ctx[], o: FillOptions, plant: PlantType, how: Pick<BedPlanting, 'method' | 'bought'>, strict: boolean, tally?: Tally, follow = false, anchors?: Anchor[], before = false) {
  let top: { x: Ctx; c: number; r: number; ev: Extract<Eval, { ok: true }> } | null = null;
  if (anchors) {
    const keep: Anchor[] = [];
    for (const a of anchors) {
      const ev = evaluate(a.x, o, plant, how, a.c, a.r, strict, follow, before);
      if (!ev.ok) continue;
      keep.push(a);
      if (!top || ev.score > top.ev.score) top = { x: a.x, c: a.c, r: a.r, ev };
    }
    anchors.length = 0;
    anchors.push(...keep);
    return top;
  }
  for (const x of xs)
    for (let r = 0; r + plant.span <= x.h; r++)
      for (let c = 0; c + plant.span <= x.w; c++) {
        if (follow || before ? !x.occ[r * x.w + c].length : !x.free[r * x.w + c]) continue;
        const ev = evaluate(x, o, plant, how, c, r, strict, follow, before);
        if (ev.ok) {
          if (!top || ev.score > top.ev.score) top = { x, c, r, ev };
        } else if (tally) {
          if (ev.why === 'sun') {
            tally.sun++;
            tally.bestSun = Math.max(tally.bestSun, ev.sun ?? 0);
          } else if (ev.why === 'time') tally.time.set(ev.detail ?? '', (tally.time.get(ev.detail ?? '') ?? 0) + 1);
          else tally[ev.why]++;
        }
      }
  return top;
}

export function explain(plant: PlantType, t: Tally): string {
  const counts: [number, string][] = [
    [t.sun, `no free square gets the ${plant.minSunHours} h of sun it needs (best ${t.bestSun.toFixed(1)} h)`],
    [[...t.time.values()].reduce((a, b) => a + b, 0), [...t.time.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'no planting window fits'],
    [t.avoid, 'every free square is next to a crop it grows badly with'],
    [t.shade, 'every free square would be shaded by, or would shade, a tall crop'],
    [t.rotation, `its family grew in every free square within the last ${ROTATION_YEARS[plant.family] ?? 0} years`],
    [t.room, 'no room left'],
  ];
  const [n, text] = counts.reduce((a, b) => (b[0] > a[0] ? b : a));
  return n > 0 ? text : 'no room left';
}

export function placeCrop(xs: Ctx[], o: FillOptions, out: Proposal[], want: Wanted, role: Proposal['role'], strict: boolean, anchors?: Anchor[]): CropResult {
  const plant = PLANT_BY_ID[want.plantId];
  const how = plantingHow(plant, o.how);
  const units = unitsFor(plant, want.plants);
  const wanted = Math.max(1, Math.round(want.plants));
  const follow = role === 'follow';
  const before = role === 'before';
  let placed = 0;
  let squares = 0;
  let shortfall: string | undefined;
  for (let u = 0; u < units; u++) {
    const tally = newTally();
    const top = best(xs, o, plant, how, strict, tally, follow, anchors, before);
    if (!top) {
      shortfall = `${placed ? `${placed} of ${wanted} planted` : 'Not planted'} — ${explain(plant, tally)}`;
      break;
    }
    const { x, c, r, ev } = top;
    const here = Math.min(plantsPerUnit(plant), wanted - placed);
    const pl: BedPlanting = {
      id: uid('pl'), plantId: plant.id, col: c, row: r, season: o.season, plannedOn: isoDate(ev.start), ...how,
      ...(here < plantsPerUnit(plant) ? { count: here } : {}),
    };
    x.work.plantings.push(pl);
    for (const [cc, rr] of cellsOf(pl)) x.byCell[rr * x.w + cc].push(pl);
    x.placed.set(plant.id, (x.placed.get(plant.id) ?? 0) + 1);
    const iv = plantingInterval(pl, o.site);
    const oc: Occ = { plant, col: c, row: r, start: iv.start.getTime(), end: iv.end.getTime() };
    for (const [cc, rr] of cellsOf(pl)) {
      x.free[rr * x.w + cc] = false;
      x.occ[rr * x.w + cc].push(oc);
      x.cellVer[rr * x.w + cc]++;
    }
    out.push({
      bedId: x.id, planting: pl, role, near: ev.near,
      ...(follow && ev.after ? { after: ev.after.map((p) => p.id) } : {}),
      ...(before && ev.before ? { before: ev.before.map((p) => p.id) } : {}),
    });
    placed += here;
    squares += plant.span * plant.span;
  }
  return { plantId: plant.id, role, wanted, placed, squares, reason: want.reason, shortfall };
}
