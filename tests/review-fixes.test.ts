// Regression tests for the 2026-11-06 code review: unreadable data files, the early-January
// archive range, irrigation dates in the site's time zone, and sky photos following a re-based map.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonFiles } from '../server/storage/files.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import type { DailyWeather, WeatherBundle } from '../src/core/model/types.ts';

const dir = mkdtempSync(join(tmpdir(), 'jardin-review-'));

describe('data files', () => {
  it('falls back only for missing files; an unreadable garden refuses to load', async () => {
    const files = createJsonFiles(dir);
    expect(await files.read('nope.json', { a: 1 })).toEqual({ a: 1 });
    writeFileSync(join(dir, 'broken.json'), '{"version": 1, "beds": [');
    expect(await files.read('broken.json', 'fallback')).toBe('fallback');
    await expect(files.read('broken.json', 'fallback', { critical: true })).rejects.toThrow(/won't replace it with defaults/);
  }, 15000);
});

describe('weather & water dates', () => {
  it('asks for no archive in early January (the forecast already covers December)', async () => {
    const { fetchSeasonWeather } = await import('../src/core/weather/weather.ts');
    const urls: string[] = [];
    const fetchFn = async (url: string) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => ({ daily: { time: [], temperature_2m_max: [], temperature_2m_min: [], precipitation_sum: [], et0_fao_evapotranspiration: [] } }) };
    };
    const day = (date: string): DailyWeather => ({ date, tMaxC: 5, tMinC: -2, precipMm: 0, et0Mm: 1, forecast: false });
    const forecast = { lat: 33, lon: -86, timezone: 'America/Chicago', utcOffsetSeconds: -21600, today: '2027-01-15', daily: [day('2026-12-16'), day('2027-01-15')], fetchedAt: '' } as WeatherBundle;
    await fetchSeasonWeather(35, -78, forecast, fetchFn);
    for (const u of urls) {
      const s = /start_date=([\d-]+)/.exec(u)![1];
      const e = /end_date=([\d-]+)/.exec(u)![1];
      expect(s <= e).toBe(true);
    }
  });

  it('counts a watering on the site’s local date', async () => {
    const { simulateWater } = await import('../src/core/water/balance.ts');
    const bed = newBed({ id: 'w1' });
    const weather: DailyWeather[] = ['2027-05-31', '2027-06-01'].map((date) => ({ date, tMaxC: 25, tMinC: 15, precipMm: 0, et0Mm: 4, forecast: false }));
    // 9 pm on May 31 in Chicago (UTC−5 in summer) is 02:00 UTC on June 1.
    const ev = [{ id: 'e', bedId: 'w1', start: '2027-06-01T02:00:00Z', minutes: 10, depthMm: 5, source: 'manual' as const }];
    const sim = simulateWater(bed, weather, ev, { utcOffsetSeconds: -5 * 3600 });
    expect(sim.days.find((d) => d.date === '2027-05-31')!.irrigation).toBe(5);
    expect(sim.days.find((d) => d.date === '2027-06-01')!.irrigation).toBe(0);
  });
});

describe('map frame', () => {
  it('moves sky photos with everything else', async () => {
    const { translateGarden } = await import('../src/core/site/lot.ts');
    const g = sampleGarden();
    g.site.skyPhotos = [{ id: 'p', name: 'Back bed', x: 10, y: 20, headingDeg: 0, headingSource: 'manual', width: 100, height: 50 }, { id: 'q', name: 'Unplaced', headingDeg: 0, headingSource: 'unknown', width: 100, height: 50 }];
    const t = translateGarden(g, 12, -3);
    expect(t.site.skyPhotos![0]).toMatchObject({ x: 22, y: 17 });
    expect(t.site.skyPhotos![1].x).toBeUndefined();
  });
});
