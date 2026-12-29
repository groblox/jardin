// Auto-fill at both ends of the season: cool crops that are out before the summer crop goes in, and fall
// crops that follow it, in squares that are already spoken for in summer.
import { isFiller, FAMILIAR, UNUSUAL } from './plan.ts';
import { type FillOptions, sizeOf, type Proposal, type CropResult, plantsPerUnit } from './model.ts';
import { type Ctx, evaluate } from './evaluate.ts';
import { type Anchor, placeCrop, best } from './place.ts';
import type { Bed, Site } from '../../model/types.ts';
import { PLANTS, PLANT_BY_ID, type PlantType } from '../../crops/plants.ts';
import { plantTimeline, seasonFor } from '../schedule.ts';
import { cellsOf, occupancyDays, plantingInterval } from '../occupancy.ts';
import { plantingHow } from '../seedstart.ts';
import { addDays } from '../../shared/util.ts';

/**
 * Cool-season crops worth planning after a summer crop: sown for fall, annual, and finished before winter
 * ties the square up. Garlic is left out on purpose (planted in fall, it holds its square until next June).
 */
export const isFollowOn = (p: PlantType) => isFiller(p) && p.season === 'cool' && (p.fallSowWeeks ?? 0) > 0 && p.daysToMaturity <= 150;

/**
 * Fast cool-season crops worth planning in early spring before a summer crop goes into the square (3.9):
 * annual, one square at a time, and quick enough to harvest and clear before warm-season planting.
 */
export const isEarlySpring = (p: PlantType) =>
  isFiller(p) && p.season === 'cool' && p.span === 1 && p.daysToMaturity <= 55 && !!(p.directSow || p.transplantWeeks != null);

/** The earliest day any early-spring crop can be harvested and cleared from a square this season. */
export function firstSpringEnd(site: Site, season: number, notBefore?: Date): Date {
  const s = seasonFor(site, season);
  const springCutoff = addDays(s.lastFrost, 28);
  let earliest = addDays(s.firstFrost, 365);
  for (const p of PLANTS) {
    if (!isEarlySpring(p)) continue;
    const how = plantingHow(p);
    const t = plantTimeline(p, s);
    const start = how.method === 'transplant' ? t.transplant : t.directSow?.[0];
    const windowEnd = how.method === 'transplant' ? (t.transplant ? addDays(t.transplant, 21) : undefined) : t.directSow?.[1];
    if (!start || !windowEnd || start > springCutoff) continue;
    const cand = notBefore && notBefore > start ? notBefore : start;
    if (cand > windowEnd) continue;
    const end = addDays(cand, occupancyDays(p, how.method));
    if (end < earliest) earliest = end;
  }
  return earliest;
}

/**
 * Squares planted this season whose first crop goes in late enough for an early-spring crop to finish before it.
 * A quick count for the dialog (an upper bound: the plan itself decides what fits, with sun, shade and rotation).
 */
export function springRoom(bed: Bed, o: Pick<FillOptions, 'site' | 'season' | 'notBefore'>): number {
  const { w, h } = sizeOf(bed);
  const earliestEnd = firstSpringEnd(o.site, o.season, o.notBefore).getTime();
  const first = new Map<number, number>();
  for (const pl of bed.plantings) {
    if (pl.season !== o.season || !PLANT_BY_ID[pl.plantId]) continue;
    const start = plantingInterval(pl, o.site).start.getTime();
    for (const [c, r] of cellsOf(pl))
      if (c >= 0 && r >= 0 && c < w && r < h) {
        const i = r * w + c;
        first.set(i, Math.min(first.get(i) ?? Infinity, start));
      }
  }
  let n = 0;
  for (const start of first.values()) if (start >= earliestEnd) n++;
  return n;
}

/** Why an early-spring crop goes where it does, from what follows it. */
function beforeReason(plant: PlantType, beforeIds: string[]): string {
  const next = beforeIds.map((id) => PLANT_BY_ID[id]).filter(Boolean);
  const names = next.map((p) => p.name);
  const list = names.length > 3 ? `${names.slice(0, 3).join(', ')} and others` : names.join(', ');
  const heavy = next.some((p) => p.feeder === 'heavy');
  const why = heavy && plant.feeder === 'fixer' ? ' — a legume fixes nitrogen ahead of it' : heavy && plant.feeder === 'light' ? ' — a light feeder before heavy ones' : '';
  return `Before ${list || 'the summer crops'}${why}`;
}

/**
 * Early-spring pass (3.9): fast cool-season crops into squares that sit empty until warm-season crops go in
 * after frost. Shaped like the follow-on pass, and never repeats a family in the same squares or adds to picks.
 */
export function fillBefore(xs: Ctx[], o: FillOptions, proposals: Proposal[], crops: CropResult[], picked: ReadonlySet<string>, amounts: ReadonlyMap<string, number> = new Map()): void {
  const earliestEnd = firstSpringEnd(o.site, o.season, o.notBefore).getTime();
  let room = 0;
  for (const x of xs) for (const oc of x.occ) if (oc.length && Math.min(...oc.map((p) => p.start)) >= earliestEnd) room++;
  if (!room) return;
  const cap = Math.min(8, Math.max(1, Math.ceil(room / 5)));
  const mine = new Map<string, number>();
  const family = new Map<string, number>();
  const anchors = new Map<string, Anchor[]>();
  const anchorsFor = (plant: PlantType, how: ReturnType<typeof plantingHow>): Anchor[] => {
    let list = anchors.get(plant.id);
    if (!list) {
      list = [];
      for (const x of xs)
        for (let r = 0; r + plant.span <= x.h; r++)
          for (let c = 0; c + plant.span <= x.w; c++) if (x.occ[r * x.w + c].length && evaluate(x, o, plant, how, c, r, true, false, true).ok) list.push({ x, c, r });
      anchors.set(plant.id, list);
    }
    return list;
  };
  for (const [id, plants] of amounts) {
    const plant = PLANT_BY_ID[id];
    if (!plant || !isEarlySpring(plant) || picked.has(id)) continue;
    const res = placeCrop(xs, o, proposals, { plantId: id, plants }, 'before', true, anchorsFor(plant, plantingHow(plant, o.how)));
    if (!res.placed) {
      crops.push({ ...res, reason: undefined });
      continue;
    }
    mine.set(id, res.squares);
    family.set(plant.family, (family.get(plant.family) ?? 0) + 1);
    const before = [...new Set(proposals.filter((p) => p.role === 'before' && p.planting.plantId === id).flatMap((p) => p.before ?? []))];
    crops.push({ ...res, reason: beforeReason(plant, before) });
  }
  for (let round = 0; round < 2; round++) {
    const pool = PLANTS.filter((p) => isEarlySpring(p) && !picked.has(p.id) && !amounts.has(p.id) && 2 * cap - (mine.get(p.id) ?? 0) >= p.span * p.span);
    const base = new Map<string, number>();
    for (const plant of pool) {
      const how = plantingHow(plant, o.how);
      const top = best(xs, o, plant, how, true, undefined, false, anchorsFor(plant, how), true);
      if (!top) continue;
      const next = top.ev.before ?? [];
      const feeder = (next.some((p) => p.feeder === 'heavy') && (plant.feeder === 'light' || plant.feeder === 'fixer')) || (next.some((p) => p.feeder === 'fixer') && plant.feeder === 'heavy') ? 1.5 : 0;
      base.set(plant.id, top.ev.score + 0.4 * Math.min(3, plant.yieldLbPerSqFt) + (FAMILIAR.has(plant.id) ? 1.5 : UNUSUAL.has(plant.id) ? -2 : 0) + feeder);
    }
    for (;;) {
      let pick: { plant: PlantType; score: number } | null = null;
      for (const plant of pool) {
        const b = base.get(plant.id);
        if (b == null) continue;
        const score = b - 0.7 * (family.get(plant.family) ?? 0);
        if (!pick || score > pick.score) pick = { plant, score };
      }
      if (!pick) break;
      const plant = pick.plant;
      base.delete(plant.id);
      const left = 2 * cap - (mine.get(plant.id) ?? 0);
      const units = Math.max(1, Math.floor(Math.min(cap, left) / (plant.span * plant.span)));
      const res = placeCrop(xs, o, proposals, { plantId: plant.id, plants: units * plantsPerUnit(plant) }, 'before', true, anchorsFor(plant, plantingHow(plant, o.how)));
      if (!res.placed) continue;
      mine.set(plant.id, (mine.get(plant.id) ?? 0) + res.squares);
      family.set(plant.family, (family.get(plant.family) ?? 0) + 1);
      const before = [...new Set(proposals.filter((p) => p.role === 'before' && p.planting.plantId === plant.id).flatMap((p) => p.before ?? []))];
      const prevRes = crops.find((c) => c.role === 'before' && c.plantId === plant.id);
      if (prevRes) {
        prevRes.placed += res.placed;
        prevRes.squares += res.squares;
        prevRes.wanted = prevRes.placed;
        prevRes.reason = beforeReason(plant, before);
      } else crops.push({ ...res, wanted: res.placed, shortfall: undefined, reason: beforeReason(plant, before) });
    }
  }
}

/** The last day any follow-on crop can still go in for the season's fall (the end of the latest fall sowing window). */
export function lastFallStart(site: Site, season: number): Date {
  const first = seasonFor(site, season).firstFrost;
  let last = addDays(first, -365);
  for (const p of PLANTS)
    if (isFollowOn(p)) {
      const d = addDays(first, 14 - Math.round(p.fallSowWeeks! * 7));
      if (d > last) last = d;
    }
  return last;
}

/**
 * Squares planted this season whose last crop is out early enough for a fall crop to follow. A quick count
 * for the dialog (an upper bound: the plan itself decides what fits, with sun, shade and rotation).
 */
export function followRoom(bed: Bed, o: Pick<FillOptions, 'site' | 'season'>): number {
  const { w, h } = sizeOf(bed);
  const last = lastFallStart(o.site, o.season).getTime();
  const out = new Map<number, number>();
  for (const pl of bed.plantings) {
    if (pl.season !== o.season || !PLANT_BY_ID[pl.plantId]) continue;
    const end = plantingInterval(pl, o.site).end.getTime();
    for (const [c, r] of cellsOf(pl)) if (c >= 0 && r >= 0 && c < w && r < h) out.set(r * w + c, Math.max(out.get(r * w + c) ?? 0, end));
  }
  let n = 0;
  for (const end of out.values()) if (end <= last) n++;
  return n;
}

/** Why a follow-on crop goes where it does, from what it follows. */
function followReason(plant: PlantType, afterIds: string[]): string {
  const prev = afterIds.map((id) => PLANT_BY_ID[id]).filter(Boolean);
  const names = prev.map((p) => p.name);
  const list = names.length > 3 ? `${names.slice(0, 3).join(', ')} and others` : names.join(', ');
  const heavy = prev.some((p) => p.feeder === 'heavy');
  const why = heavy && plant.feeder === 'fixer' ? ' — a legume puts nitrogen back' : heavy && plant.feeder === 'light' ? ' — a light feeder after heavy ones' : '';
  return `After ${list || 'the summer crops'}${why}`;
}

/**
 * Last pass: cool-season crops into the squares whose summer crop will be out in time for a fall sowing.
 * Shaped like the filler (a handful of crops, none taking more than about a fifth of the room, best score
 * first), and it never adds to what the gardener picked: they chose those numbers.
 */
export function fillFollowOns(xs: Ctx[], o: FillOptions, proposals: Proposal[], crops: CropResult[], picked: ReadonlySet<string>, amounts: ReadonlyMap<string, number> = new Map()): void {
  const last = lastFallStart(o.site, o.season).getTime();
  let room = 0;
  for (const x of xs) for (const oc of x.occ) if (oc.length && Math.max(...oc.map((p) => p.end)) <= last) room++;
  if (!room) return;
  const cap = Math.min(8, Math.max(1, Math.ceil(room / 5)));
  const mine = new Map<string, number>();
  const family = new Map<string, number>();
  // Each crop's squares, found once by a full scan and trimmed as the plan fills up (see `best`).
  const anchors = new Map<string, Anchor[]>();
  const anchorsFor = (plant: PlantType, how: ReturnType<typeof plantingHow>): Anchor[] => {
    let list = anchors.get(plant.id);
    if (!list) {
      list = [];
      for (const x of xs)
        for (let r = 0; r + plant.span <= x.h; r++)
          for (let c = 0; c + plant.span <= x.w; c++) if (x.occ[r * x.w + c].length && evaluate(x, o, plant, how, c, r, true, true).ok) list.push({ x, c, r });
      anchors.set(plant.id, list);
    }
    return list;
  };
  // Fall crops whose number was set by hand in the review go in first, with that number; the rest share what's left.
  for (const [id, plants] of amounts) {
    const plant = PLANT_BY_ID[id];
    if (!plant || !isFollowOn(plant) || picked.has(id)) continue;
    const res = placeCrop(xs, o, proposals, { plantId: id, plants }, 'follow', true, anchorsFor(plant, plantingHow(plant, o.how)));
    if (!res.placed) {
      crops.push({ ...res, reason: undefined });
      continue;
    }
    mine.set(id, res.squares);
    family.set(plant.family, (family.get(plant.family) ?? 0) + 1);
    const after = [...new Set(proposals.filter((p) => p.role === 'follow' && p.planting.plantId === id).flatMap((p) => p.after ?? []))];
    crops.push({ ...res, reason: followReason(plant, after) });
  }
  for (let round = 0; round < 2; round++) {
    const pool = PLANTS.filter((p) => isFollowOn(p) && !picked.has(p.id) && !amounts.has(p.id) && 2 * cap - (mine.get(p.id) ?? 0) >= p.span * p.span);
    // Score each crop once per round, at its best square; the variety penalty is applied as crops are chosen.
    const base = new Map<string, number>();
    for (const plant of pool) {
      const how = plantingHow(plant, o.how);
      const top = best(xs, o, plant, how, true, undefined, true, anchorsFor(plant, how));
      if (!top) continue;
      const prev = top.ev.after ?? [];
      // Light feeders and legumes after heavy feeders (and the reverse) rebuild the soil.
      const feeder = (prev.some((p) => p.feeder === 'heavy') && (plant.feeder === 'light' || plant.feeder === 'fixer')) || (prev.some((p) => p.feeder === 'fixer') && plant.feeder === 'heavy') ? 1.5 : 0;
      base.set(plant.id, top.ev.score + 0.4 * Math.min(3, plant.yieldLbPerSqFt) + (FAMILIAR.has(plant.id) ? 1.5 : UNUSUAL.has(plant.id) ? -2 : 0) + feeder);
    }
    for (;;) {
      let pick: { plant: PlantType; score: number } | null = null;
      for (const plant of pool) {
        const b = base.get(plant.id);
        if (b == null) continue;
        const score = b - 0.7 * (family.get(plant.family) ?? 0);
        if (!pick || score > pick.score) pick = { plant, score };
      }
      if (!pick) break;
      const plant = pick.plant;
      base.delete(plant.id);
      const left = 2 * cap - (mine.get(plant.id) ?? 0);
      const units = Math.max(1, Math.floor(Math.min(cap, left) / (plant.span * plant.span)));
      const res = placeCrop(xs, o, proposals, { plantId: plant.id, plants: units * plantsPerUnit(plant) }, 'follow', true, anchorsFor(plant, plantingHow(plant, o.how)));
      if (!res.placed) continue;
      mine.set(plant.id, (mine.get(plant.id) ?? 0) + res.squares);
      family.set(plant.family, (family.get(plant.family) ?? 0) + 1);
      const after = [...new Set(proposals.filter((p) => p.role === 'follow' && p.planting.plantId === plant.id).flatMap((p) => p.after ?? []))];
      const prevRes = crops.find((c) => c.role === 'follow' && c.plantId === plant.id);
      if (prevRes) {
        prevRes.placed += res.placed;
        prevRes.squares += res.squares;
        prevRes.wanted = prevRes.placed;
        prevRes.reason = followReason(plant, after);
      } else crops.push({ ...res, wanted: res.placed, shortfall: undefined, reason: followReason(plant, after) });
    }
  }
}
