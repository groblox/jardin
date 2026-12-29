// Small gardens to test with.
import { newBed } from '../../src/core/gardenfile/defaults.ts';
import { migrateGarden } from '../../src/core/gardenfile/migrate.ts';
import { sampleGarden } from '../../src/core/gardenfile/sample.ts';
import type { Bed, BedPlanting, DailyWeather, Garden, WeatherBundle } from '../../src/core/model/types.ts';
import { PLANT_BY_ID } from '../../src/core/crops/plants.ts';
import { placeCrop } from '../../src/core/planning/place.ts';
import { seasonFor } from '../../src/core/planning/schedule.ts';
import { plantingHow } from '../../src/core/planning/seedstart.ts';
import { addDays, fToC, isoDate, parseIso } from '../../src/core/shared/util.ts';
import { syntheticWeather } from '../../scripts/fake-weather.ts';

/** The day it is in the specs, in the middle of a growing season. */
export const TODAY = '2027-06-15';
export const YEAR = 2027;
export const today = () => parseIso(TODAY);

export const sample = (): Garden => migrateGarden(sampleGarden(today()), today());

/** An open lot with nothing on it but these beds. */
export function gardenWith(...beds: Bed[]): Garden {
  const g = sample();
  return { ...g, site: { ...g.site, obstacles: [] }, beds, journal: [], seeds: [] };
}

let n = 0;
export const planting = (plantId: string, more: Partial<BedPlanting> = {}): BedPlanting => ({ id: `t${++n}`, plantId, col: 0, row: 0, season: YEAR, ...plantingHow(PLANT_BY_ID[plantId] ?? PLANT_BY_ID.tomato), ...more });
/** A crop that has been in the ground for a while. */
export const growing = (plantId: string, more: Partial<BedPlanting> = {}, days = 40): BedPlanting => planting(plantId, { plantedOn: isoDate(addDays(today(), -days)), ...more });

export const bed = (widthFt: number, lengthFt: number, plantings: BedPlanting[] = [], more: Partial<Bed> = {}): Bed => newBed({ id: `bed${++n}`, name: 'Bed 1', x: 30, y: 30, widthFt, lengthFt, plantings, ...more });

/** Plan a crop in a square the way the Beds page does, from the start of the season. */
export function plant(b: Bed, plantId: string, col = 0, row = 0, season = YEAR, view = addDays(seasonFor(gardenWith().site, season).lastFrost, -56)): Bed {
  const { site } = gardenWith();
  const res = placeCrop(b, site, { plant: PLANT_BY_ID[plantId], how: plantingHow(PLANT_BY_ID[plantId]), col, row, season, view });
  if (res.status !== 'placed') throw new Error(`${plantId} did not go in: ${res.status === 'refused' ? res.reason : 'busy'}`);
  return res.bed;
}

const DAY: Omit<DailyWeather, 'date' | 'forecast'> = { tMaxC: 24, tMinC: 14, precipMm: 0, precipProb: 0, et0Mm: 5, weatherCode: 1 };

/** Plain, mild, dry weather around today, with some days changed. Day 0 is today. */
export function weather(changes: Record<number, Partial<DailyWeather>> = {}, { hourly = false } = {}): WeatherBundle {
  const { hourly: hours, ...w } = syntheticWeather({ today: TODAY });
  const at = w.daily.findIndex((d) => d.date === TODAY);
  return { ...w, daily: w.daily.map((d, i) => ({ date: d.date, forecast: d.forecast, ...DAY, ...changes[i - at] })), ...(hourly ? { hourly: hours } : {}) };
}
export const lowOf = (f: number) => ({ tMinC: fToC(f) });
