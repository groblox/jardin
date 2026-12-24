// Finding a date and a square for a crop: its planting windows, and when its squares are free.
import { sharesCell, cellsOf, plantingInterval, occupancyDays, overlaps, type Interval } from './occupancy.ts';
import type { Bed, BedPlanting, Site } from '../model/types.ts';
import { PLANT_BY_ID, type PlantType } from '../crops/plants.ts';
import { plantTimeline, seasonFor, type Season } from './schedule.ts';
import { addDays, fmtDate, isoDate } from '../shared/util.ts';

/**
 * Date ranges in which the crop may go into the bed this season, each with its usual date
 * (the packet's transplant date, the start of the sowing window, the fall sowing date).
 */
export function plantingWindows(plant: PlantType, method: BedPlanting['method'], season: Season): [Date, Date, Date][] {
  const t = plantTimeline(plant, season);
  const w: [Date, Date, Date][] = [];
  // Frost-tender transplants never go out before a week past the average last frost.
  const safe = addDays(season.lastFrost, 7);
  const outFrom = (d: Date) => (plant.frost === 'tender' && d < safe ? safe : d);
  const transplantWindow = (tr: Date): [Date, Date, Date] => {
    const from = outFrom(addDays(tr, -7));
    return [from, addDays(tr, 21), tr < from ? from : tr];
  };
  if (method === 'transplant' && t.transplant) w.push(transplantWindow(t.transplant));
  if (t.directSow) w.push([t.directSow[0], t.directSow[1], t.directSow[0]]);
  if (!w.length && t.transplant) w.push(transplantWindow(t.transplant));
  if (t.fallSow) w.push([addDays(t.fallSow, -7), addDays(t.fallSow, 14), t.fallSow]);
  return w.sort((a, b) => a[0].getTime() - b[0].getTime());
}

/** Latest sensible maturity date for the crop's frost tolerance. */
function latestMaturity(plant: PlantType, season: Season): Date {
  const slack = plant.frost === 'tender' ? -7 : plant.frost === 'half-hardy' ? 21 : 60;
  return addDays(season.firstFrost, slack);
}

export type ScheduleResult = { ok: true; start: Date; window: number } | { ok: false; reason: string };

/**
 * Find the earliest date ≥ `earliest` in one of the crop's planting windows when all of its
 * squares are free for the whole time it needs them.
 */
export function scheduleSlot(
  bed: Bed,
  site: Site,
  plant: PlantType,
  method: BedPlanting['method'],
  col: number,
  row: number,
  seasonYear: number,
  opts: { earliest?: Date; ignoreId?: string } = {},
): ScheduleResult {
  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  if (col < 0 || row < 0 || col + plant.span > w || row + plant.span > h) return { ok: false, reason: `${plant.name} needs ${plant.span}×${plant.span} squares here` };
  const season = seasonFor(site, seasonYear);
  const cells: [number, number][] = [];
  for (let r = 0; r < plant.span; r++) for (let c = 0; c < plant.span; c++) cells.push([col + c, row + r]);
  const busy = bed.plantings
    .filter((pl) => pl.id !== opts.ignoreId && PLANT_BY_ID[pl.plantId] && sharesCell(cellsOf(pl), cells))
    .map((pl) => ({ ...plantingInterval(pl, site), name: PLANT_BY_ID[pl.plantId].name }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const dur = occupancyDays(plant, method);
  const toHarvest = Math.round(plant.daysToMaturity * (method === 'transplant' ? 0.88 : 1));
  // Garlic and similar overwinter on purpose; skip the "mature before frost" rule for them.
  const frostBound = !plant.perennial && !(plant.frost === 'hardy' && plant.daysToMaturity > 150);
  const windows = plantingWindows(plant, method, season);
  if (!windows.length) return { ok: false, reason: `No planting window for ${plant.name} with your frost dates` };
  let lastConflict: string | null = null;
  for (const [wi, [, we, usual]] of windows.entries()) {
    let cand = opts.earliest && opts.earliest > usual ? opts.earliest : usual;
    for (let guard = 0; guard < 50 && cand <= we; guard++) {
      const iv = { start: cand, end: addDays(cand, dur) };
      const clash = busy.find((b) => overlaps(iv as Interval, b));
      if (clash) {
        lastConflict = `${clash.name} until ${isoDate(clash.end)}`;
        cand = clash.end > cand ? clash.end : addDays(cand, 1);
        continue;
      }
      if (frostBound && addDays(cand, toHarvest) > latestMaturity(plant, season) && wi === windows.length - 1) {
        return { ok: false, reason: `${plant.name} wouldn't mature before frost if planted ${isoDate(cand)}` };
      }
      if (frostBound && addDays(cand, toHarvest) > latestMaturity(plant, season)) break;
      return { ok: true, start: cand, window: wi };
    }
  }
  return { ok: false, reason: lastConflict ? `Square busy (${lastConflict}) through ${plant.name}'s planting windows` : `Past ${plant.name}'s planting windows for ${seasonYear}` };
}

export type PlaceResult = ScheduleResult & { earlierThanShown?: boolean };

/**
 * Where a crop clicked into a square goes: the first free slot in its planting windows on or after
 * the date the grid shows (so sliding to September and clicking lettuce plans fall lettuce). When
 * nothing fits from that date on, the first free slot from `notBefore` (usually today) instead, so
 * a grid left on a late date never blocks crops that fit earlier in the season.
 */
export function scheduleNear(
  bed: Bed,
  site: Site,
  plant: PlantType,
  method: BedPlanting['method'],
  col: number,
  row: number,
  seasonYear: number,
  shown: Date,
  notBefore?: Date,
): PlaceResult {
  const from = notBefore && notBefore > shown ? notBefore : shown;
  const near = scheduleSlot(bed, site, plant, method, col, row, seasonYear, { earliest: from });
  if (near.ok) return near;
  const any = scheduleSlot(bed, site, plant, method, col, row, seasonYear, { earliest: notBefore });
  return any.ok ? { ...any, earlierThanShown: any.start < from } : any;
}

/** Whether a planting can sit in other squares on the same dates: in the bed and clear of other crops. */
export function canMoveTo(bed: Bed, site: Site, pl: BedPlanting, col: number, row: number): { ok: true } | { ok: false; reason: string } {
  const plant = PLANT_BY_ID[pl.plantId];
  if (!plant) return { ok: false, reason: 'Unknown crop' };
  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  if (col < 0 || row < 0 || col + plant.span > w || row + plant.span > h) return { ok: false, reason: `${plant.name} needs ${plant.span}×${plant.span} squares there` };
  const moved = { ...pl, col, row };
  const iv = plantingInterval(pl, site);
  const clash = bed.plantings.find((o) => o.id !== pl.id && PLANT_BY_ID[o.plantId] && sharesCell(cellsOf(o), cellsOf(moved)) && overlaps(iv, plantingInterval(o, site)));
  if (clash) {
    const oi = plantingInterval(clash, site);
    return { ok: false, reason: `${PLANT_BY_ID[clash.plantId].name} is there ${fmtDate(oi.start)} – ${fmtDate(oi.end)}` };
  }
  return { ok: true };
}
