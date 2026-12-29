// Auto-fill: how good is this square for this crop? Judged by the same rules the Beds page checks (sun in
// each square, tall crops’ shade, poor companions, crop rotation, planting windows), so a plan built here is
// never one the page would flag as broken.
import { type FillBed, type FillOptions, sizeOf } from './model.ts';
import type { Bed, BedPlanting, Pt } from '../../model/types.ts';
import { PLANT_BY_ID, ROTATION_YEARS, type PlantType } from '../../crops/plants.ts';
import { shadowDirection } from '../bed.ts';
import { dirOnBed } from '../../site/bedgeo.ts';
import { plantTimeline, seasonFor } from '../schedule.ts';
import { cellsOf, occupancyDays, plantingInterval } from '../occupancy.ts';
import { scheduleSlot, type ScheduleResult } from '../slots.ts';
import { addDays } from '../../shared/util.ts';

export interface Occ {
  plant: PlantType;
  col: number;
  row: number;
  /** In the ground from / until, as ms timestamps (plain numbers: these are compared very many times). */
  start: number;
  end: number;
}

export interface Ctx {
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

export function makeCtx(fb: FillBed, o: FillOptions): Ctx {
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

export type Eval =
  | { ok: true; score: number; start: Date; near: string[]; /** before-pass only: what goes in after it */ before?: PlantType[]; /** follow-on only: what it goes in after */ after?: PlantType[] }
  | { ok: false; why: 'room' | 'sun' | 'time' | 'avoid' | 'shade' | 'rotation'; sun?: number; detail?: string };

export interface Tally {
  room: number;
  sun: number;
  bestSun: number;
  time: Map<string, number>;
  avoid: number;
  shade: number;
  rotation: number;
}

export const newTally = (): Tally => ({ room: 0, sun: 0, bestSun: 0, time: new Map(), avoid: 0, shade: 0, rotation: 0 });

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
export function evaluate(x: Ctx, o: FillOptions, plant: PlantType, how: Pick<BedPlanting, 'method' | 'bought'>, c: number, r: number, strict: boolean, follow = false, before = false): Eval {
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
