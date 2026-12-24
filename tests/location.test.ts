import { describe, expect, it } from 'vitest';
import { migrateGarden } from '../src/core/gardenfile/migrate.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { syncLocation } from '../src/core/gardenfile/location.ts';
import { distanceKm, frostDatesStale } from '../src/core/weather/weather.ts';

describe('garden location', () => {
  it('moves lat/lon to the lot when the photo was placed somewhere else', () => {
    const g = sampleGarden();
    // Photo pinned in Birmingham, AL while lat/lon still say Philadelphia (older versions did this).
    g.site.geo = { lat: 33.5207, lon: -86.8025, x: g.site.widthFt / 2, y: g.site.depthFt / 2 };
    const m = migrateGarden(g);
    expect(m.site.lat).toBeCloseTo(33.5207, 4);
    expect(m.site.lon).toBeCloseTo(-86.8025, 4);
  });

  it('leaves small photo nudges alone', () => {
    const g = sampleGarden();
    g.site.geo = { lat: g.site.lat + 0.001, lon: g.site.lon, x: g.site.widthFt / 2, y: g.site.depthFt / 2 };
    expect(syncLocation(g.site)).toBe(g.site);
  });

  it('flags frost dates that were never set for this place', () => {
    const s = sampleGarden().site;
    expect(frostDatesStale(s)).toBe(false);
    expect(frostDatesStale({ ...s, frostAt: undefined })).toBe(true);
    expect(frostDatesStale({ ...s, lat: 33.4, lon: -86.8 })).toBe(true);
    expect(distanceKm({ lat: 39.95, lon: -75.16 }, { lat: 40.71, lon: -74.01 })).toBeGreaterThan(120);
  });
});
