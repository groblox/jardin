// Putting crops into squares and taking them out again. Every function returns a new bed (or the very same
// one when nothing changed), so a page can apply the result as one undo step.
import { PLANT_BY_ID, type PlantType } from '../crops/plants.ts';
import type { Bed, BedPlanting, Site } from '../model/types.ts';
import { isoDate, uid } from '../shared/util.ts';
import { cellsOf, occupancyAt, plantingInterval, squareHistory, type Interval } from './occupancy.ts';
import { canMoveTo, scheduleNear } from './slots.ts';
import { nextSuccession } from './succession.ts';

export interface Square {
  col: number;
  row: number;
}
/** What the bed grid shows: one season, on one day. */
export interface Shown {
  season: number;
  view: Date;
}
export interface Upcoming {
  p: BedPlanting;
  iv: Interval;
}

const inSquare = (p: BedPlanting, { col, row }: Square) => cellsOf(p).some(([c, r]) => c === col && r === row);
/** The season's plantings of crops Jardin knows. */
export const seasonPlantings = (bed: Bed, season: number) => bed.plantings.filter((p) => p.season === season && PLANT_BY_ID[p.plantId]);

/** The next crop due in a square after the day shown. */
export function nextInSquare(bed: Bed, site: Site, at: Square, { season, view }: Shown): Upcoming | undefined {
  return seasonPlantings(bed, season)
    .filter((p) => inSquare(p, at))
    .map((p) => ({ p, iv: plantingInterval(p, site) }))
    .filter((x) => x.iv.start > view)
    .sort((a, b) => a.iv.start.getTime() - b.iv.start.getTime())[0];
}

/** How many crops a square holds over the season. */
export const cropsInSquare = (bed: Bed, at: Square, season: number) => seasonPlantings(bed, season).filter((p) => inSquare(p, at)).length;

/** What a press on a square is about: the crop in the ground on the day shown, else the next one due. */
export function plantingInSquare(bed: Bed, site: Site, at: Square, shown: Shown): string | undefined {
  return occupancyAt(bed, site, shown.view)[at.row * Math.round(bed.widthFt) + at.col] ?? nextInSquare(bed, site, at, shown)?.p.id;
}

export interface PlaceOrder extends Shown, Square {
  plant: PlantType;
  how: Pick<BedPlanting, 'method' | 'bought'>;
  /** New plantings never go in before this day (today, unless the season is over). */
  notBefore?: Date;
  /** Leave a busy square alone instead of queueing the crop after what's there (dragging across squares). */
  skipBusy?: boolean;
}
export type Placed =
  | { status: 'placed'; bed: Bed; planting: BedPlanting; start: Date; after?: PlantType; earlierThanShown: boolean; laterWindow: boolean }
  | { status: 'busy'; bed: Bed }
  | { status: 'refused'; bed: Bed; reason: string };

/** Plan a crop in a square: the first free slot in its planting windows from the day shown. */
export function placeCrop(bed: Bed, site: Site, o: PlaceOrder): Placed {
  const { plant, how, col, row, season, view } = o;
  if (o.skipBusy) {
    const w = Math.round(bed.widthFt);
    const now = occupancyAt(bed, site, view);
    if (cellsOf({ plantId: plant.id, col, row }).some(([c, r]) => c < w && now[r * w + c])) return { status: 'busy', bed };
  }
  const slot = scheduleNear(bed, site, plant, how.method, col, row, season, view, o.notBefore);
  if (!slot.ok) return { status: 'refused', bed, reason: slot.reason };
  const planting: BedPlanting = { id: uid('pl'), plantId: plant.id, col, row, ...how, season, plannedOn: isoDate(slot.start) };
  const before = squareHistory(bed, site, col, row).filter((x) => x.iv.end <= slot.start && x.pl.season === season).pop();
  return {
    status: 'placed',
    bed: { ...bed, plantings: [...bed.plantings, planting] },
    planting,
    start: slot.start,
    after: before?.plant,
    earlierThanShown: !!slot.earlierThanShown,
    laterWindow: slot.window > 0,
  };
}

/** Take out what's in the square on the day shown, else the next crop due there. */
export function clearSquare(bed: Bed, site: Site, at: Square, shown: Shown): { bed: Bed; removed?: BedPlanting } {
  const id = plantingInSquare(bed, site, at, shown);
  const removed = id ? bed.plantings.find((p) => p.id === id) : undefined;
  return removed ? { bed: { ...bed, plantings: bed.plantings.filter((p) => p.id !== id) }, removed } : { bed };
}

/** Move a planting to other squares on the same dates. */
export function movePlanting(bed: Bed, site: Site, id: string, to: Square): { ok: true; bed: Bed } | { ok: false; reason: string } {
  const pl = bed.plantings.find((p) => p.id === id);
  if (!pl) return { ok: false, reason: 'It is no longer in this bed' };
  const can = canMoveTo(bed, site, pl, to.col, to.row);
  if (!can.ok) return can;
  return { ok: true, bed: { ...bed, plantings: bed.plantings.map((p) => (p.id === id ? { ...p, col: to.col, row: to.row } : p)) } };
}

/** The next sowing of the same crop, in the nearest free square. */
export function successionPlanting(bed: Bed, site: Site, pl: BedPlanting): { ok: true; planting: BedPlanting; start: Date } | { ok: false; reason: string } {
  const next = nextSuccession(bed, site, pl);
  if (!next.ok) return next;
  return {
    ok: true,
    start: next.start,
    planting: { id: uid('pl'), plantId: pl.plantId, col: next.col, row: next.row, method: pl.method, bought: pl.bought, season: pl.season, plannedOn: isoDate(next.start), count: pl.count },
  };
}

/** One drawn tile of the bed grid: a square, or all the squares of a crop that takes several. */
export interface Tile extends Square {
  cols: number;
  rows: number;
  /** Grid indexes (row × width + column) of the squares under it. */
  area: number[];
  /** The planting in the ground here on the day shown. */
  planting?: BedPlanting;
  /** Otherwise, the next one due. */
  next?: Upcoming;
}

/**
 * The bed as tiles on the day shown. A crop that takes several squares (squash, melons…) is one tile over
 * all of them, as long as nothing else shows in any of those squares; otherwise each square is its own.
 */
export function bedTiles(bed: Bed, site: Site, shown: Shown): Tile[] {
  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  const occ = occupancyAt(bed, site, shown.view);
  const next = occ.map((id, i) => (id ? undefined : nextInSquare(bed, site, { col: i % w, row: Math.floor(i / w) }, shown)));
  const merged = new Map<number, number[]>(); // keyed by the tile's top-left square
  const covered = new Set<number>();
  for (const p of bed.plantings) {
    if ((PLANT_BY_ID[p.plantId]?.span ?? 1) < 2 || p.col >= w || p.row >= h) continue;
    const area = cellsOf(p).filter(([c, r]) => c < w && r < h).map(([c, r]) => r * w + c);
    const alone = area.every((i) => occ[i] === p.id) || area.every((i) => next[i]?.p.id === p.id);
    if (area.length < 2 || !alone) continue;
    merged.set(area[0], area);
    for (const i of area.slice(1)) covered.add(i);
  }
  const tiles: Tile[] = [];
  occ.forEach((id, i) => {
    if (covered.has(i)) return;
    const area = merged.get(i) ?? [i];
    const last = area[area.length - 1];
    const col = i % w;
    const row = Math.floor(i / w);
    tiles.push({
      col, row, area,
      cols: (last % w) - col + 1,
      rows: Math.floor(last / w) - row + 1,
      planting: id ? bed.plantings.find((p) => p.id === id) : undefined,
      next: next[i],
    });
  });
  return tiles;
}
