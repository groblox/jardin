// The hours of sun kept on each bed, which the watering model reads.
import { describe, expect, it } from 'vitest';
import type { Garden, SkyPhoto } from '../src/core/model/types.ts';
import { withBedSun } from '../src/core/sun/bedsun.ts';
import type { SunMap } from '../src/core/sun/sunmap.ts';
import { bed, gardenWith } from './support/gardens.ts';

/** 8 hours of sun west of x = 50, 4 hours east of it. */
const map: SunMap = (() => {
  const cols = 100, rows = 100;
  const half = (west: number, east: number) => Float32Array.from({ length: cols * rows }, (_, i) => (i % cols < 50 ? west : east));
  return { cols, rows, cellFt: 1, sunHours: half(8, 4), dli: half(40, 20), blocked: new Uint8Array(cols * rows), maxSunHours: 13, openDli: 50, dates: [] };
})();
const photo = (more: Partial<SkyPhoto>): SkyPhoto => ({ id: 'p', name: 'Sky', headingDeg: 0, headingSource: 'camera', width: 2, height: 1, result: { sunHours: 6, maxSunHours: 12, months: [], computedAt: '' }, ...more });
const sunOf = (g: Garden) => withBedSun(g, map, 'now').beds.map((b) => b.analysis!);

describe('the sun on a bed', () => {
  it('is the average over its squares', () => {
    const [west, across] = sunOf(gardenWith(bed(4, 4, [], { x: 10 }), bed(4, 4, [], { x: 48 })));
    expect(west).toMatchObject({ sunHours: 8, dli: 40, maxSunHours: 13, source: 'model' });
    expect(across).toMatchObject({ sunHours: 6, dli: 30 });
  });

  it('comes from a sky photo taken in the bed, when there is one', () => {
    const g = gardenWith(bed(4, 4, [], { x: 10 }));
    const at = (more: Partial<SkyPhoto>): Garden => ({ ...g, site: { ...g.site, skyPhotos: [photo(more)] } });
    expect(sunOf(at({ x: 12, y: 32 }))[0]).toMatchObject({ sunHours: 6, dli: 30, maxSunHours: 12, source: 'photo' });
    expect(sunOf(at({ x: 60, y: 32 }))[0].source).toBe('model');
    expect(sunOf(at({}))[0].source).toBe('model');
  });

  it('leaves the garden alone when nothing changed, so nothing is saved for it', () => {
    const once = withBedSun(gardenWith(bed(4, 4)), map, 'now');
    expect(withBedSun(once, map, 'later')).toBe(once);
  });
});
