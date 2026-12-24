// Automatic placement: given the crops wanted (and how many plants of each), put them into the empty
// squares of the chosen beds where they will do best, then fill what is left with other crops.
//
// *What* to grow and *how many* is judgement, and comes from advice.ts (Claude, or a built-in estimate when
// Claude isn’t linked). *Where* is decided here. A square counts as empty when nothing is planned in it for
// the season; with `followOn` a last pass plans fall crops into the squares that are not.
import { type Wanted, type FillBed, type FillOptions, type Role, type FillPlan, type Proposal, type CropResult, plantsPerUnit } from './model.ts';
import { makeCtx, newTally } from './evaluate.ts';
import { best, explain, placeCrop } from './place.ts';
import { fillBefore, fillFollowOns } from './shoulders.ts';
import type { BedPlanting, Garden } from '../../model/types.ts';
import { PLANTS, PLANT_BY_ID, type PlantType } from '../../crops/plants.ts';
import { bedWarnings, plantCount, type Warning } from '../bed.ts';
import { occupancyDays } from '../occupancy.ts';
import { plantingHow } from '../seedstart.ts';

/** Hardest to place first: big sprawlers, then tall crops (they claim the shadow edge), then sun-hungry ones. */
const placementOrder = (a: Wanted, b: Wanted) => {
  const pa = PLANT_BY_ID[a.plantId];
  const pb = PLANT_BY_ID[b.plantId];
  return pb.span - pa.span || pb.heightFt - pa.heightFt || pb.minSunHours - pa.minSunHours;
};

/** Crops the built-in filler may choose from: annual, productive, not sprawling or needing a block. */
const NOT_FILLER = new Set(['corn', 'sunflower']);

export const isFiller = (p: PlantType) => !p.perennial && p.yieldLbPerSqFt > 0 && p.span <= 2 && !NOT_FILLER.has(p.id);

/** What most home gardens grow, and what a household has to go looking for: nudges the built-in filler. */
export const FAMILIAR = new Set(['bean', 'pole-bean', 'cucumber', 'zucchini', 'lettuce', 'leaf-lettuce', 'spinach', 'kale', 'chard', 'carrot', 'beet', 'radish', 'onion', 'garlic', 'pea', 'broccoli', 'cabbage', 'pepper', 'basil', 'cilantro', 'parsley', 'dill', 'scallion', 'potato', 'cherry-tomato', 'eggplant', 'arugula', 'tomato']);

export const UNUSUAL = new Set(['peanut', 'celery', 'parsnip', 'kohlrabi', 'okra', 'tomatillo', 'fennel', 'sweet-potato', 'bok-choy', 'brussels-sprouts', 'habanero', 'cayenne', 'poblano', 'banana-pepper', 'turnip', 'leek', 'collards', 'watermelon', 'melon', 'pumpkin', 'winter-squash', 'cauliflower', 'cowpea', 'yardlong-bean', 'malabar-spinach', 'amaranth', 'fava', 'edamame', 'butternut', 'yellow-squash', 'mizuna', 'daikon', 'napa-cabbage', 'ground-cherry', 'bitter-melon', 'sour-gherkin', 'garden-huckleberry']);

/** Crops (other than `exclude`) that can be placed in at least one empty square, for Claude to choose among. */
export function fillCandidates(beds: FillBed[], o: FillOptions, exclude: Iterable<string> = []): string[] {
  const xs = beds.map((b) => makeCtx(b, o));
  const skip = new Set(exclude);
  return PLANTS.filter((p) => isFiller(p) && !skip.has(p.id) && best(xs, o, p, plantingHow(p, o.how), true)).map((p) => p.id);
}

/** Whether a crop can be placed anywhere at all (and if not, why) — for flagging picks before planning. */
export function canPlaceAnywhere(beds: FillBed[], o: FillOptions, plantId: string): { ok: true } | { ok: false; reason: string } {
  const plant = PLANT_BY_ID[plantId];
  if (!plant) return { ok: false, reason: 'Unknown crop' };
  const xs = beds.map((b) => makeCtx(b, o));
  const tally = newTally();
  if (best(xs, o, plant, plantingHow(plant, o.how), false, tally)) return { ok: true };
  const why = explain(plant, tally);
  return { ok: false, reason: why.charAt(0).toUpperCase() + why.slice(1) };
}

export interface FillRequest {
  /** What the gardener asked for, in the order they care about. */
  picks: Wanted[];
  /** Crops chosen to fill the rest, best first (Claude's list). */
  suggestions?: Wanted[];
  /** After those, fill whatever is left with other crops that suit the beds. Default true. */
  fillRest?: boolean;
  /**
   * Plan fast cool-season crops into squares whose first crop goes in after frost, so the spring crop
   * is harvested and cleared before the warm-season crop is planted (3.9).
   */
  beforeOn?: boolean;
  /**
   * Last of all, plan cool-season crops into squares that are already planted this season, to go in once the
   * crop there is out (fall crops after summer ones). Default false here; the Auto-fill dialog turns it on.
   */
  followOn?: boolean;
  /**
   * Plant counts set by hand in the review for crops the gardener didn't pick, keyed `${role}:${plantId}`
   * with role 'suggested', 'before' or 'follow'. Such a crop is placed with that number ahead of the automatic
   * filling of its kind, and the filling never adds to it.
   */
  amounts?: Record<string, number>;
}

/** The hand-set counts for one role, as whole plants ≥ 1 by plant id. */
function amountsFor(req: FillRequest, role: Role): Map<string, number> {
  const out = new Map<string, number>();
  for (const [key, n] of Object.entries(req.amounts ?? {})) {
    if (!key.startsWith(`${role}:`) || !Number.isFinite(n) || n < 1) continue;
    out.set(key.slice(role.length + 1), Math.min(500, Math.round(n)));
  }
  return out;
}

export function planFill(beds: FillBed[], req: FillRequest, o: FillOptions): FillPlan {
  const xs = beds.map((b) => makeCtx(b, o));
  const proposals: Proposal[] = [];
  const crops: CropResult[] = [];
  const used = new Set<string>();

  for (const want of [...req.picks.filter((w) => PLANT_BY_ID[w.plantId])].sort(placementOrder)) {
    if (used.has(want.plantId)) continue;
    used.add(want.plantId);
    crops.push(placeCrop(xs, o, proposals, want, 'pick', false));
  }
  // Keep the picks in the order they were given.
  crops.sort((a, b) => req.picks.findIndex((w) => w.plantId === a.plantId) - req.picks.findIndex((w) => w.plantId === b.plantId));

  const set = amountsFor(req, 'suggested');
  for (const want of req.suggestions ?? []) {
    const plant = PLANT_BY_ID[want.plantId];
    if (!plant || used.has(want.plantId) || !isFiller(plant) || !xs.some((x) => x.free.some(Boolean))) continue;
    used.add(want.plantId);
    const res = placeCrop(xs, o, proposals, set.has(want.plantId) ? { ...want, plants: set.get(want.plantId)! } : want, 'suggested', true);
    if (res.placed) crops.push(res);
  }
  // Filler crops whose number was set by hand in the review: placed like a suggestion, before the rest is filled.
  for (const [id, plants] of set) {
    const plant = PLANT_BY_ID[id];
    if (!plant || used.has(id) || !isFiller(plant)) continue;
    used.add(id);
    const res = placeCrop(xs, o, proposals, { plantId: id, plants }, 'suggested', true);
    const near = [...new Set(proposals.filter((p) => p.planting.plantId === id).flatMap((p) => p.near))];
    crops.push({ ...res, reason: !res.placed ? undefined : near.length ? `Grows well beside ${near.slice(0, 3).join(', ')}` : `Adds variety (${plant.family.toLowerCase()})` });
  }

  if (req.fillRest !== false) {
    const anyFree = () => xs.some((x) => x.free.some(Boolean));
    const free = xs.reduce((n, x) => n + x.free.filter(Boolean).length, 0);
    // No single filler crop takes more than about a sixth of the space in one go.
    const capSquares = Math.min(8, Math.max(1, Math.ceil(free / 6)));
    const picked = new Set(req.picks.map((w) => w.plantId));
    const familyCount = new Map<string, number>();
    for (const c of crops) if (c.placed) familyCount.set(PLANT_BY_ID[c.plantId].family, (familyCount.get(PLANT_BY_ID[c.plantId].family) ?? 0) + 1);
    // Round 1 uses crops not used yet; if squares are still empty, later rounds may reuse any filler
    // (but never add to what the gardener picked: they chose those numbers).
    for (let round = 0; round < 3 && anyFree(); round++) {
      // No filler crop ends up with more than two rounds' worth, however many rounds it takes.
      const room = (p: PlantType) => 2 * capSquares - (crops.find((c) => c.plantId === p.id)?.squares ?? 0);
      const pool = PLANTS.filter((p) => isFiller(p) && !picked.has(p.id) && !set.has(p.id) && (round > 0 || !used.has(p.id)) && room(p) >= p.span * p.span);
      while (pool.length && anyFree()) {
        let pick: { plant: PlantType; score: number } | null = null;
        for (const plant of pool) {
          const top = best(xs, o, plant, plantingHow(plant, o.how), true);
          if (!top) continue;
          // A good neighbour and a good spot, productive, in the ground a good while, a familiar crop, and variety.
          const score =
            top.ev.score + 0.4 * Math.min(3, plant.yieldLbPerSqFt) + Math.min(1, occupancyDays(plant, 'direct') / 150) +
            (FAMILIAR.has(plant.id) ? 1.5 : UNUSUAL.has(plant.id) ? -2 : 0) - 0.7 * (familyCount.get(plant.family) ?? 0);
          if (!pick || score > pick.score) pick = { plant, score };
        }
        if (!pick) break;
        const plant = pick.plant;
        pool.splice(pool.indexOf(plant), 1);
        used.add(plant.id);
        const units = Math.max(1, Math.floor(Math.min(capSquares, room(plant)) / (plant.span * plant.span)));
        const res = placeCrop(xs, o, proposals, { plantId: plant.id, plants: units * plantsPerUnit(plant) }, 'suggested', true);
        if (!res.placed) continue;
        const near = [...new Set(proposals.filter((p) => p.planting.plantId === plant.id).flatMap((p) => p.near))];
        const prev = crops.find((c) => c.plantId === plant.id);
        if (prev) {
          prev.placed += res.placed;
          prev.squares += res.squares;
          prev.wanted = prev.placed;
        } else {
          // It may take fewer than the cap; what it took stands.
          crops.push({ ...res, wanted: res.placed, shortfall: undefined, reason: near.length ? `Grows well beside ${near.slice(0, 3).join(', ')}` : `Adds variety (${plant.family.toLowerCase()})` });
        }
        familyCount.set(plant.family, (familyCount.get(plant.family) ?? 0) + 1);
      }
    }
  }

  const pickedSet = new Set(req.picks.map((w) => w.plantId));
  if (req.beforeOn) fillBefore(xs, o, proposals, crops, pickedSet, amountsFor(req, 'before'));
  if (req.followOn) fillFollowOns(xs, o, proposals, crops, pickedSet, amountsFor(req, 'follow'));

  const emptyLeft: Record<string, number> = {};
  for (const x of xs) emptyLeft[x.id] = x.free.filter(Boolean).length;
  return { proposals, crops, emptyLeft, newWarnings: newChecks(beds, proposals, o) };
}

/** Bed checks the proposals would add: those on the beds after the plan that were not there before. */
function newChecks(beds: FillBed[], proposals: Proposal[], o: FillOptions): FillPlan['newWarnings'] {
  const key = (w: Warning) => w.group ?? `${w.level}|${w.message}`;
  const out: FillPlan['newWarnings'] = [];
  for (const fb of beds) {
    const mine = proposals.filter((p) => p.bedId === fb.bed.id);
    if (!mine.length) continue;
    const before = new Set(bedWarnings(fb.bed, o.site, fb.sunAt, o.season).map(key));
    const after = { ...fb.bed, plantings: [...fb.bed.plantings, ...mine.map((p) => p.planting)] };
    const seen = new Set<string>();
    for (const w of bedWarnings(after, o.site, fb.sunAt, o.season)) {
      const k = key(w);
      if (before.has(k) || seen.has(k)) continue;
      seen.add(k);
      out.push({ bedId: fb.bed.id, warning: w });
    }
  }
  return out;
}

/** The garden with the plan's plantings added (those in `skip` — proposal planting ids — left out). */
export function applyPlan(g: Garden, plan: FillPlan, skip: ReadonlySet<string> = new Set()): Garden {
  const byBed = new Map<string, BedPlanting[]>();
  for (const p of plan.proposals) {
    if (skip.has(p.planting.id)) continue;
    byBed.set(p.bedId, [...(byBed.get(p.bedId) ?? []), p.planting]);
  }
  if (!byBed.size) return g;
  return { ...g, beds: g.beds.map((b) => (byBed.has(b.id) ? { ...b, plantings: [...b.plantings, ...byBed.get(b.id)!] } : b)) };
}

/** Plants the plan puts in, counting each planting as the Beds page does. */
export const plantsPlaced = (ps: Proposal[]) => ps.reduce((n, p) => n + plantCount(p.planting, PLANT_BY_ID[p.planting.plantId]), 0);
