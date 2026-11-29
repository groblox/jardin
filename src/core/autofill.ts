// Automatic placement: given the crops wanted (and how many plants of each), put them into the empty
// squares of the chosen beds where they will do best, then fill what is left with other crops.
//
// *What* to grow and *how many* is judgement, and comes from core/advice.ts (Claude, or a built-in
// estimate when Claude isn't linked). *Where* is decided here, by the same rules the Beds page checks
// — sun in each square, tall crops' shade, poor companions, crop rotation, planting windows — so a plan
// built here is never one the page would flag as broken.
//
// Scope: a square counts as empty when nothing is planned in it for the season; picks, suggestions
// and filler go there. With `followOn` there is a last pass over the squares that are NOT empty: a
// cool-season crop is planned after the crop already there comes out (a fall crop after summer
// tomatoes), on the same sun / shade / companion / rotation rules, starting inside its fall window.
import type { Bed, BedPlanting, Garden, Pt, Site } from './types.ts';
import { PLANTS, PLANT_BY_ID, ROTATION_YEARS, type PlantType } from './plants.ts';
import { bedWarnings, shadowDirection, plantCount, type Warning } from './bed.ts';
import { bedToMap, dirOnBed } from './bedgeo.ts';
import { sampleMap } from './placement.ts';
import type { SunMap } from './shade.ts';
import { plantTimeline, seasonFor } from './schedule.ts';
import { cellsOf, occupancyDays, plantingInterval, scheduleSlot, type ScheduleResult } from './succession.ts';
import { plantingHow, type How } from './seedstart.ts';
import { addDays, isoDate, uid } from './util.ts';

export interface FillBed {
  bed: Bed;
  /** Hours of direct sun a square gets (season average). Absent = unknown, so sun is not checked. */
  sunAt?: (col: number, row: number) => number;
}

export interface FillOptions {
  site: Site;
  /** The season being planned (year of its spring last frost). */
  season: number;
  /** Nothing is planned before this date (today); absent for a season that is already over. */
  notBefore?: Date;
  /** How new plantings start; absent = each crop's usual way. */
  how?: How;
}

/** A crop to place and how many plants of it. */
export interface Wanted {
  plantId: string;
  plants: number;
  reason?: string;
}

/** How a crop came to be in the plan. */
export type Role = 'pick' | 'suggested' | 'before' | 'follow';

export interface Proposal {
  bedId: string;
  planting: BedPlanting;
  /** A crop the gardener picked, one chosen to fill the space left, an early-spring crop ahead of a summer one, or a cool-season crop that follows a summer one. */
  role: Role;
  /** Companions growing beside it. */
  near: string[];
  /** For a 'before' crop: the crops (catalogue ids) in its squares that go in after it finishes. */
  before?: string[];
  /** For a 'follow' crop: the crops (catalogue ids) in its squares that it goes in after. */
  after?: string[];
}

export interface CropResult {
  plantId: string;
  role: Role;
  wanted: number;
  placed: number;
  squares: number;
  /** Why this crop, and why this many (from Claude or the built-in estimate). */
  reason?: string;
  /** Set when fewer were placed than wanted: why not. */
  shortfall?: string;
}

export interface FillPlan {
  proposals: Proposal[];
  crops: CropResult[];
  /** Squares still empty after the plan, by bed id. */
  emptyLeft: Record<string, number>;
  /** Checks the plan would raise on the Beds page that were not there before. */
  newWarnings: { bedId: string; warning: Warning }[];
}

// ---------------------------------------------------------------------------------------------
// Quantities. A "unit" is what one click on the Beds grid plants: a square (perSquare plants) for
// ordinary crops, a span × span block (one plant) for sprawlers.

export const squaresPerPlant = (p: PlantType) => (p.span > 1 ? p.span * p.span : 1 / p.perSquare);
export const unitsFor = (p: PlantType, plants: number) => Math.max(1, p.span > 1 ? Math.round(plants) : Math.ceil(plants / p.perSquare));
export const squaresFor = (p: PlantType, plants: number) => unitsFor(p, plants) * p.span * p.span;
const plantsPerUnit = (p: PlantType) => (p.span > 1 ? 1 : p.perSquare);

const sizeOf = (bed: Bed) => ({ w: Math.max(0, Math.round(bed.widthFt)), h: Math.max(0, Math.round(bed.lengthFt)) });

/** Squares with nothing planned in them for the season. */
export function emptySquares(bed: Bed, season: number): number {
  const { w, h } = sizeOf(bed);
  const used = new Set<number>();
  for (const pl of bed.plantings)
    if (pl.season === season && PLANT_BY_ID[pl.plantId]) for (const [c, r] of cellsOf(pl)) if (c >= 0 && r >= 0 && c < w && r < h) used.add(r * w + c);
  return w * h - used.size;
}

/** Sun hours for each square of a bed: from the sun map when there is one, else the bed's own average. */
export function bedSunAt(bed: Bed, map: SunMap | null | undefined): ((col: number, row: number) => number) | undefined {
  if (map) return (c, r) => sampleMap(map, 'sunHours', ...bedToMap(bed, c + 0.5, r + 0.5));
  const avg = bed.analysis?.sunHours;
  return avg != null ? () => avg : undefined;
}

// ---------------------------------------------------------------------------------------------
// Working state

interface Occ {
  plant: PlantType;
  col: number;
  row: number;
  /** In the ground from / until, as ms timestamps (plain numbers: these are compared very many times). */
  start: number;
  end: number;
}

interface Ctx {
  id: string;
  /** The bed with the plan's plantings added as they are decided (scheduling reads it). */
  work: Bed;
  w: number;
  h: number;
  sun: (number | undefined)[];
  free: boolean[];
  occ: Occ[][];
  /** Families grown in each square in earlier seasons. */
  past: { family: string; season: number }[][];
  /** Direction shadows fall, on this bed's grid. */
  shadow: Pt;
  slots: Map<string, ReturnType<typeof scheduleSlot>>;
  /** Plantings of each crop this plan has put in this bed so far. */
  placed: Map<string, number>;
  /** Every planting (any season, existing or the plan's) touching each square: all `scheduleSlot` needs to see. */
  byCell: BedPlanting[][];
  /** Bumped for a square whenever the plan puts something in it. */
  cellVer: number[];
  /** Early-spring slots, valid while none of the footprint's squares has changed (`ver` = sum of their cellVer). */
  bslots: Map<string, { ver: number; res: ScheduleResult }>;
  /** Follow-on slots, valid while none of the footprint's squares has changed (`ver` = sum of their cellVer). */
  fslots: Map<string, { ver: number; res: ScheduleResult }>;
  /** Each crop's fall sowing window this season, as ms timestamps (null = not sown for fall), by crop id. */
  fall: Map<string, { from: number; last: number } | null>;
}

function makeCtx(fb: FillBed, o: FillOptions): Ctx {
  const { w, h } = sizeOf(fb.bed);
  const n = w * h;
  const free: boolean[] = new Array(n).fill(true);
  const occ: Occ[][] = Array.from({ length: n }, () => []);
  const past: Ctx['past'] = Array.from({ length: n }, () => []);
  const byCell: BedPlanting[][] = Array.from({ length: n }, () => []);
  for (const pl of fb.bed.plantings) {
    const plant = PLANT_BY_ID[pl.plantId];
    if (!plant) continue;
    const iv = plantingInterval(pl, o.site);
    const o1: Occ = { plant, col: pl.col, row: pl.row, start: iv.start.getTime(), end: iv.end.getTime() };
    for (const [c, r] of cellsOf(pl)) {
      if (c < 0 || r < 0 || c >= w || r >= h) continue;
      const i = r * w + c;
      byCell[i].push(pl);
      if (pl.season === o.season) {
        free[i] = false;
        occ[i].push(o1);
      } else if (pl.season < o.season) past[i].push({ family: plant.family, season: pl.season });
    }
  }
  const sun: (number | undefined)[] = [];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) sun.push(fb.sunAt?.(c, r));
  return {
    id: fb.bed.id,
    work: { ...fb.bed, plantings: [...fb.bed.plantings] },
    w, h, sun, free, occ, past,
    shadow: dirOnBed(fb.bed, shadowDirection(o.site)),
    slots: new Map(),
    placed: new Map(),
    byCell,
    cellVer: new Array(n).fill(0),
    bslots: new Map(),
    fslots: new Map(),
    fall: new Map(),
  };
}

/**
 * The bed as `scheduleSlot` needs to see it for a footprint: only the plantings that touch its squares
 * (that is all it ever looks at, so the answer is the same, without walking every planting in the bed).
 */
function nearby(x: Ctx, cells: number[]): Bed {
  const set = new Set<BedPlanting>();
  for (const i of cells) for (const pl of x.byCell[i]) set.add(pl);
  return { ...x.work, plantings: [...set] };
}

/** Ranking penalty for a conflict the Beds page would flag; larger than all the bonuses together. */
const CONFLICT = 20;

type Eval =
  | { ok: true; score: number; start: Date; near: string[]; /** before-pass only: what goes in after it */ before?: PlantType[]; /** follow-on only: what it goes in after */ after?: PlantType[] }
  | { ok: false; why: 'room' | 'sun' | 'time' | 'avoid' | 'shade' | 'rotation'; sun?: number; detail?: string };

interface Tally {
  room: number;
  sun: number;
  bestSun: number;
  time: Map<string, number>;
  avoid: number;
  shade: number;
  rotation: number;
}
const newTally = (): Tally => ({ room: 0, sun: 0, bestSun: 0, time: new Map(), avoid: 0, shade: 0, rotation: 0 });

/**
 * Whether `plant` can go with its top-left corner at (c, r), and how good a place that is. `strict`
 * (crops chosen for the gardener, not by them) refuses squares the Beds page would warn about; a
 * crop the gardener asked for still goes there, at the bottom of the ranking, if nothing else is left.
 *
 * `follow` is the follow-on pass: the crop goes where something is already planned this season, starting
 * once the last crop there is out (and never in the family of anything grown there this season).
 * `before` is the early-spring pass: a fast cool-season crop goes into a square that is empty until a
 * warm-season crop is planted later, finishing (harvest and cleanup included) on or before that crop's start.
 */
function evaluate(x: Ctx, o: FillOptions, plant: PlantType, how: Pick<BedPlanting, 'method' | 'bought'>, c: number, r: number, strict: boolean, follow = false, before = false): Eval {
  const s = plant.span;
  if (c + s > x.w || r + s > x.h) return { ok: false, why: 'room' };
  const cells: number[] = [];
  for (let dr = 0; dr < s; dr++)
    for (let dc = 0; dc < s; dc++) {
      const i = (r + dr) * x.w + c + dc;
      if (follow || before ? !x.occ[i].length : !x.free[i]) return { ok: false, why: 'room' };
      cells.push(i);
    }

  const suns = cells.map((i) => x.sun[i]).filter((v): v is number => v != null);
  const sun = suns.length ? suns.reduce((a, b) => a + b, 0) / suns.length : undefined;
  if (sun != null && sun < plant.minSunHours) return { ok: false, why: 'sun', sun };

  // Follow-on or early-spring: what this season already has in these squares, and when it starts / ends.
  let earliest = o.notBefore;
  let preceding: PlantType[] = [];
  let following: PlantType[] = [];
  let freedOn = 0;
  let firstIn = Infinity;
  if (follow) {
    const there = cells.flatMap((i) => x.occ[i]);
    for (const oc of there) if (oc.end > freedOn) freedOn = oc.end;
    // A brassica doesn't follow a brassica: nothing of its family has been in these squares this season.
    if (there.some((oc) => oc.plant.family === plant.family)) return { ok: false, why: 'rotation' };
    preceding = [...new Map(there.filter((oc) => oc.end === freedOn).map((oc) => [oc.plant.id, oc.plant])).values()];
    if (!earliest || freedOn > earliest.getTime()) earliest = new Date(freedOn);
    // A follow-on is a FALL planting: never earlier than its fall sowing window (so no cool crop is squeezed
    // in between spring and summer ones), and refused outright once that window has closed.
    let fw = x.fall.get(plant.id);
    if (fw === undefined) {
      const sow = plantTimeline(plant, seasonFor(o.site, o.season)).fallSow;
      fw = sow ? { from: addDays(sow, -7).getTime(), last: addDays(sow, 14).getTime() } : null;
      x.fall.set(plant.id, fw);
    }
    if (!fw) return { ok: false, why: 'time', detail: `${plant.name} isn't sown for fall` };
    if (earliest!.getTime() < fw.from) earliest = new Date(fw.from);
    if (earliest!.getTime() > fw.last) return { ok: false, why: 'time', detail: `Out of the ground too late for ${plant.name}` };
  } else if (before) {
    const there = cells.flatMap((i) => x.occ[i]);
    for (const oc of there) if (oc.start < firstIn) firstIn = oc.start;
    if (there.some((oc) => oc.plant.family === plant.family)) return { ok: false, why: 'rotation' };
    following = [...new Map(there.filter((oc) => oc.start === firstIn).map((oc) => [oc.plant.id, oc.plant])).values()];
  }

  let slot: ScheduleResult;
  if (follow) {
    // Reused until the plan puts something else in one of these squares.
    const ver = cells.reduce((a, i) => a + x.cellVer[i], 0);
    const fk = `${plant.id}:${c},${r}`;
    const hit = x.fslots.get(fk);
    if (hit && hit.ver === ver) slot = hit.res;
    else {
      slot = scheduleSlot(nearby(x, cells), o.site, plant, how.method, c, r, o.season, { earliest });
      x.fslots.set(fk, { ver, res: slot });
    }
  } else if (before) {
    const ver = cells.reduce((a, i) => a + x.cellVer[i], 0);
    const bk = `${plant.id}:${c},${r}`;
    const hit = x.bslots.get(bk);
    if (hit && hit.ver === ver) slot = hit.res;
    else {
      slot = scheduleSlot(nearby(x, cells), o.site, plant, how.method, c, r, o.season, { earliest });
      x.bslots.set(bk, { ver, res: slot });
    }
  } else {
    const key = `${plant.id}:${c},${r}`;
    let cached = x.slots.get(key);
    if (!cached) {
      cached = scheduleSlot(nearby(x, cells), o.site, plant, how.method, c, r, o.season, { earliest: o.notBefore });
      x.slots.set(key, cached);
    }
    slot = cached;
  }
  if (!slot.ok) return { ok: false, why: 'time', detail: slot.reason };
  const start = slot.start;
  const startMs = start.getTime();
  const endMs = startMs + occupancyDays(plant, how.method) * 86400000;
  if (before && endMs > firstIn) return { ok: false, why: 'time', detail: `Not out in time for ${following[0]?.name ?? 'the summer crop'}` };
  const together = (oc: Occ) => oc.start < endMs && startMs < oc.end;

  // Neighbours in the squares touching the footprint.
  const ring = new Set<Occ>();
  for (let rr = Math.max(0, r - 1); rr <= Math.min(x.h - 1, r + s); rr++)
    for (let cc = Math.max(0, c - 1); cc <= Math.min(x.w - 1, c + s); cc++) for (const oc of x.occ[rr * x.w + cc]) if (together(oc)) ring.add(oc);
  let avoid = 0;
  let same = 0;
  let sameFamily = 0;
  const friends = new Map<string, string>();
  for (const oc of ring) {
    const p = oc.plant;
    if (plant.avoid.includes(p.id) || p.avoid.includes(plant.id)) avoid++;
    else if (plant.companions.includes(p.id) || p.companions.includes(plant.id)) friends.set(p.id, p.name);
    if (p.id === plant.id) same++;
    else if (p.family === plant.family) sameFamily++;
  }

  // Shade, exactly as bedWarnings sees it: a crop 4 ft+ tall shades much shorter sun-lovers up to 3
  // squares away on the shadow side.
  const [sx, sy] = x.shadow;
  let shaded = 0;
  for (let rr = Math.max(0, r - 3); rr <= Math.min(x.h - 1, r + 3); rr++)
    for (let cc = Math.max(0, c - 3); cc <= Math.min(x.w - 1, c + 3); cc++)
      for (const oc of x.occ[rr * x.w + cc]) {
        if (oc.col !== cc || oc.row !== rr) continue;
        const dx = oc.col - c;
        const dy = oc.row - r;
        const dist = Math.hypot(dx, dy);
        if (dist === 0 || dist > 3) continue;
        // The cheap height / direction tests first, the date test only for a pair that could shade.
        const shades = plant.heightFt >= 4 && oc.plant.heightFt < plant.heightFt * 0.6 && oc.plant.sun !== 'shade' && (dx * sx + dy * sy) / dist > 0.7;
        const shadedBy = oc.plant.heightFt >= 4 && plant.heightFt < oc.plant.heightFt * 0.6 && plant.sun !== 'shade' && (-dx * sx - dy * sy) / dist > 0.7;
        if ((shades || shadedBy) && together(oc)) shaded += (shades ? 1 : 0) + (shadedBy ? 1 : 0);
      }

  // Rotation: the same family in these squares within its rotation interval.
  const years = plant.perennial ? 0 : (ROTATION_YEARS[plant.family] ?? 0);
  const rotation = years > 0 && cells.some((i) => x.past[i].some((p) => p.family === plant.family && o.season - p.season < years));

  if (strict) {
    if (avoid) return { ok: false, why: 'avoid' };
    if (shaded) return { ok: false, why: 'shade' };
    if (rotation) return { ok: false, why: 'rotation' };
  }

  let score = 0;
  if (sun != null) {
    score += 2 * Math.min(1, sun / plant.idealSunHours);
    // Crops happy in part shade shouldn't take the sunniest squares from the sun-lovers.
    if (plant.minSunHours < 5) score -= 0.15 * Math.max(0, sun - plant.idealSunHours);
  }
  // Tall crops go on the side shadows fall toward; low sun-lovers get the other side.
  const half = (Math.abs(sx) * (x.w - 1)) / 2 + (Math.abs(sy) * (x.h - 1)) / 2;
  const along = (c + (s - 1) / 2 - (x.w - 1) / 2) * sx + (r + (s - 1) / 2 - (x.h - 1) / 2) * sy;
  const edge = half > 0 ? along / half : 0; // +1 on the shadow side, −1 on the far side
  if (plant.heightFt >= 4) score += 2.5 * edge;
  else if (plant.heightFt <= 1.5 && plant.minSunHours >= 5) score -= 0.6 * edge;
  score += 1.5 * Math.min(3, friends.size);
  score += 0.8 * Math.min(2, same);
  // Keep a crop together in one bed rather than scattering it.
  if (x.placed.get(plant.id)) score += 1.2;
  score -= 0.3 * Math.min(2, sameFamily);
  // What the Beds page would warn about outweighs every bonus above (they add up to about 11), so a
  // square with a conflict is only used when no square without one is left.
  score -= CONFLICT * Math.min(2, avoid);
  score -= CONFLICT * Math.min(2, shaded);
  if (rotation) score -= CONFLICT;
  // A fall crop that goes in soon after the summer one is out beats one that leaves the square bare for weeks;
  // an early-spring crop that finishes close to when the summer crop goes in uses more of the spring gap.
  if (follow) score -= Math.max(0, (startMs - freedOn) / 86400000) / 60;
  if (before) score -= Math.max(0, (firstIn - endMs) / 86400000) / 60;
  // Deterministic, tidy ties: top-left first.
  score -= (r * x.w + c) * 1e-4;
  return { ok: true, score, start, near: [...friends.values()], ...(follow ? { after: preceding } : {}), ...(before ? { before: following } : {}) };
}

/** A square a crop could still go in (early-spring or follow-on pass). */
interface Anchor {
  x: Ctx;
  c: number;
  r: number;
}

/**
 * The best square for `plant`. In the early-spring and follow-on passes `anchors` may be given: the squares
 * the crop was found able to take. Planting only ever takes room away, so a square that fails now never works
 * again; failures are dropped from the list as it is walked and later calls get cheaper.
 */
function best(xs: Ctx[], o: FillOptions, plant: PlantType, how: Pick<BedPlanting, 'method' | 'bought'>, strict: boolean, tally?: Tally, follow = false, anchors?: Anchor[], before = false) {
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

function explain(plant: PlantType, t: Tally): string {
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

// ---------------------------------------------------------------------------------------------

function placeCrop(xs: Ctx[], o: FillOptions, out: Proposal[], want: Wanted, role: Proposal['role'], strict: boolean, anchors?: Anchor[]): CropResult {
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

/** Hardest to place first: big sprawlers, then tall crops (they claim the shadow edge), then sun-hungry ones. */
const placementOrder = (a: Wanted, b: Wanted) => {
  const pa = PLANT_BY_ID[a.plantId];
  const pb = PLANT_BY_ID[b.plantId];
  return pb.span - pa.span || pb.heightFt - pa.heightFt || pb.minSunHours - pa.minSunHours;
};

/** Crops the built-in filler may choose from: annual, productive, not sprawling or needing a block. */
const NOT_FILLER = new Set(['corn', 'sunflower']);
const isFiller = (p: PlantType) => !p.perennial && p.yieldLbPerSqFt > 0 && p.span <= 2 && !NOT_FILLER.has(p.id);
/** What most home gardens grow, and what a household has to go looking for: nudges the built-in filler. */
const FAMILIAR = new Set(['bean', 'pole-bean', 'cucumber', 'zucchini', 'lettuce', 'leaf-lettuce', 'spinach', 'kale', 'chard', 'carrot', 'beet', 'radish', 'onion', 'garlic', 'pea', 'broccoli', 'cabbage', 'pepper', 'basil', 'cilantro', 'parsley', 'dill', 'scallion', 'potato', 'cherry-tomato', 'eggplant', 'arugula', 'tomato']);
const UNUSUAL = new Set(['peanut', 'celery', 'parsnip', 'kohlrabi', 'okra', 'tomatillo', 'fennel', 'sweet-potato', 'bok-choy', 'brussels-sprouts', 'habanero', 'cayenne', 'poblano', 'banana-pepper', 'turnip', 'leek', 'collards', 'watermelon', 'melon', 'pumpkin', 'winter-squash', 'cauliflower', 'cowpea', 'yardlong-bean', 'malabar-spinach', 'amaranth', 'fava', 'edamame', 'butternut', 'yellow-squash', 'mizuna', 'daikon', 'napa-cabbage', 'ground-cherry', 'bitter-melon', 'sour-gherkin', 'garden-huckleberry']);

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
function fillBefore(xs: Ctx[], o: FillOptions, proposals: Proposal[], crops: CropResult[], picked: ReadonlySet<string>, amounts: ReadonlyMap<string, number> = new Map()): void {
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
function fillFollowOns(xs: Ctx[], o: FillOptions, proposals: Proposal[], crops: CropResult[], picked: ReadonlySet<string>, amounts: ReadonlyMap<string, number> = new Map()): void {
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
