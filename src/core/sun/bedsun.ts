// How much sun each bed gets in the growing season, kept on the bed for the watering model.
import type { Bed, Garden, SkyPhoto } from '../model/types.ts';
import { bedSquareCentres } from '../site/bedgeo.ts';
import { photoInBed } from './skyphoto.ts';
import { sampleMap } from './placement.ts';
import type { SunMap } from './sunmap.ts';

type BedSun = NonNullable<Bed['analysis']>;

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
const overBed = (map: SunMap, field: 'sunHours' | 'dli', bed: Bed) => mean(bedSquareCentres(bed).map(([x, y]) => sampleMap(map, field, x, y)));

/** Hours of sun a day, averaged over a bed's squares. */
export const bedSunHours = (map: SunMap, bed: Bed): number => overBed(map, 'sunHours', bed);

/** What the map says for a bed. A sky photo taken in the bed is a measurement, so it wins over the model. */
function bedSun(bed: Bed, map: SunMap, photos: SkyPhoto[], computedAt: string): BedSun {
  const model: BedSun = { sunHours: overBed(map, 'sunHours', bed), maxSunHours: map.maxSunHours, dli: overBed(map, 'dli', bed), computedAt, source: 'model' };

  const shots = photos.filter((p) => photoInBed(p, bed)).flatMap((p) => p.result ?? []);
  if (!shots.length) return model;
  const sunHours = mean(shots.map((r) => r.sunHours));
  const dli = model.sunHours > 0 ? (model.dli * sunHours) / model.sunHours : model.dli;
  return { sunHours, maxSunHours: mean(shots.map((r) => r.maxSunHours)), dli, computedAt, source: 'photo' };
}

const same = (a: BedSun | undefined, b: BedSun) => !!a && a.source === b.source && Math.abs(a.sunHours - b.sunHours) <= 0.05 && Math.abs(a.maxSunHours - b.maxSunHours) <= 0.05;

/** The garden with each bed's sun brought up to date; the same object when nothing changed. */
export function withBedSun(garden: Garden, map: SunMap, computedAt: string): Garden {
  const photos = garden.site.skyPhotos ?? [];
  const beds = garden.beds.map((b) => {
    const analysis = bedSun(b, map, photos, computedAt);
    return same(b.analysis, analysis) ? b : { ...b, analysis };
  });
  return beds.every((b, i) => b === garden.beds[i]) ? garden : { ...garden, beds };
}
