// Time-aware square-foot planning: each planting occupies its squares for an interval, so a square can
// carry spring lettuce, then summer beans, then fall spinach.
import type { Bed, BedPlanting, Site } from '../model/types.ts';
import { PLANT_BY_ID, type PlantType } from '../crops/plants.ts';
import { planningYear, plantTimeline, seasonFor, type Season } from './schedule.ts';
import { addDays, isoDate, parseIso } from '../shared/util.ts';

export interface Interval {
  start: Date;
  end: Date;
  /** Start comes from the plan rather than an actual planting date. */
  planned: boolean;
}

const FAR = 3650;

/** Ideal start date for a crop in a season, by method. */
export function idealStart(plant: PlantType, method: BedPlanting['method'], season: Season): Date {
  const t = plantTimeline(plant, season);
  if (method === 'transplant') return t.transplant ?? t.directSow?.[0] ?? t.fallSow ?? season.lastFrost;
  return t.directSow?.[0] ?? t.transplant ?? t.fallSow ?? season.lastFrost;
}

/** Days from going into the bed until the square is free again. */
export function occupancyDays(plant: PlantType, method: BedPlanting['method']): number {
  if (plant.perennial) return FAR;
  const toHarvest = Math.round(plant.daysToMaturity * (method === 'transplant' ? 0.88 : 1));
  return toHarvest + plant.harvestDays + 7; // a week to clear and refresh the square
}

export function plantingStart(pl: BedPlanting, site: Site): Date {
  const plant = PLANT_BY_ID[pl.plantId];
  if (pl.plantedOn) return parseIso(pl.plantedOn);
  if (pl.plannedOn) return parseIso(pl.plannedOn);
  const season = seasonFor(site, pl.season);
  // A crop this version doesn't know (a newer version's, a hand-edited file) is kept, not guessed at.
  return plant ? idealStart(plant, pl.method, season) : season.lastFrost;
}

export function plantingInterval(pl: BedPlanting, site: Site): Interval {
  const plant = PLANT_BY_ID[pl.plantId];
  const start = plantingStart(pl, site);
  // An unknown crop occupies no time, so it can't block squares or crash the views that list the bed.
  const end = pl.removedOn ? parseIso(pl.removedOn) : plant ? addDays(start, occupancyDays(plant, pl.method)) : start;
  return { start, end, planned: !pl.plantedOn };
}

export function cellsOf(pl: Pick<BedPlanting, 'plantId' | 'col' | 'row'>): [number, number][] {
  const span = PLANT_BY_ID[pl.plantId]?.span ?? 1;
  const out: [number, number][] = [];
  for (let r = 0; r < span; r++) for (let c = 0; c < span; c++) out.push([pl.col + c, pl.row + r]);
  return out;
}

export const overlaps = (a: Interval, b: { start: Date; end: Date }) => a.start < b.end && b.start < a.end;

export const sharesCell = (a: [number, number][], b: [number, number][]) => a.some(([c, r]) => b.some(([c2, r2]) => c === c2 && r === r2));

/** plantingId per cell at a given date (row-major, cols = widthFt). */
export function occupancyAt(bed: Bed, site: Site, date: Date): (string | null)[] {
  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  const grid: (string | null)[] = new Array(w * h).fill(null);
  for (const pl of bed.plantings) {
    if (!PLANT_BY_ID[pl.plantId]) continue;
    const iv = plantingInterval(pl, site);
    if (date < iv.start || date >= iv.end) continue;
    for (const [c, r] of cellsOf(pl)) if (c < w && r < h) grid[r * w + c] = pl.id;
  }
  return grid;
}

/** Everything that has grown or will grow in one square, oldest first. */
export function squareHistory(bed: Bed, site: Site, col: number, row: number) {
  return bed.plantings
    .filter((pl) => PLANT_BY_ID[pl.plantId] && cellsOf(pl).some(([c, r]) => c === col && r === row))
    .map((pl) => ({ pl, plant: PLANT_BY_ID[pl.plantId], iv: plantingInterval(pl, site) }))
    .sort((a, b) => a.iv.start.getTime() - b.iv.start.getTime());
}

/**
 * Every square of one sowing: the plantings of the same crop, season and way of starting that go
 * into this bed on the same day as `pl` (itself included, in grid order). Painting carrots across
 * eight squares makes eight plantings; this is what "all 8 squares" means.
 */
export function sowingOf(bed: Bed, site: Site, pl: BedPlanting): BedPlanting[] {
  if (!PLANT_BY_ID[pl.plantId]) return [pl];
  const day = isoDate(plantingStart(pl, site));
  return bed.plantings
    .filter((p) => p.id === pl.id || (p.plantId === pl.plantId && p.season === pl.season && p.method === pl.method && !!p.removedOn === !!pl.removedOn && isoDate(plantingStart(p, site)) === day))
    .sort((a, b) => a.row - b.row || a.col - b.col);
}

/** The crops planned in one square for a season, in the order they go in. */
export function squareSequence(bed: Bed, site: Site, col: number, row: number, season: number) {
  return squareHistory(bed, site, col, row).filter((x) => x.pl.season === season);
}

/** Which season a calendar date belongs to (the season whose spring precedes it). */
export function seasonOfDate(site: Site, d: Date): number {
  const y = d.getFullYear();
  return d >= addDays(seasonFor(site, y).lastFrost, -150) ? y : y - 1;
}

/**
 * The season a view should open on: the planning year, unless nothing is planned in it and a later
 * season has a plan (next year's garden drawn up in the fall, before this year's first frost).
 * Looks at `plantings` first (one bed's, say), then at the whole garden's.
 */
export function seasonToShow(site: Site, today: Date, plantings: BedPlanting[], gardenPlantings: BedPlanting[] = plantings): number {
  const plan = planningYear(site, today);
  for (const list of [plantings, gardenPlantings]) {
    const seasons = list.filter((p) => PLANT_BY_ID[p.plantId]).map((p) => p.season);
    if (seasons.includes(plan)) return plan;
    const later = seasons.filter((y) => y > plan);
    if (later.length) return Math.min(...later);
  }
  return plan;
}
