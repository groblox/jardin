// Regression tests for the 2026-11-06 code review: valve safety, unreadable data files, the early-January
// archive range, irrigation dates in the site's time zone, and sky photos following a re-based map.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DailyWeather, Garden, WeatherBundle } from '../src/core/types.ts';

const dir = mkdtempSync(join(tmpdir(), 'jardin-review-'));
process.env.DATA_DIR = dir;

// A fake Home Assistant: switches respond after a short delay; closing can be made to fail.
const ha = vi.hoisted(() => ({ calls: [] as [string, boolean][], failClose: false }));
vi.mock('../server/ha.ts', () => ({
  setSwitch: async (id: string, on: boolean) => {
    await new Promise((r) => setTimeout(r, 20));
    ha.calls.push([id, on]);
    if (!on && ha.failClose) throw new Error('HA unavailable');
  },
  readSensor: async () => undefined,
}));
vi.mock('../server/weather.ts', () => ({ getForecast: async () => { throw new Error('offline'); } }));

const { readJson } = await import('../server/store.ts');
const irr = await import('../server/irrigation.ts');
const { newBed, sampleGarden } = await import('../src/core/defaults.ts');

const garden: Garden = { ...sampleGarden(), beds: [newBed({ id: 'b1', name: 'Bed 1', irrigation: { ...newBed().irrigation, valveEntity: 'switch.b1' } })] };

beforeAll(async () => {
  await irr.initIrrigation(() => garden);
});

describe('valve safety', () => {
  it('rejects bad minutes before opening the valve', async () => {
    ha.calls.length = 0;
    await expect(irr.startRun('b1', NaN)).rejects.toMatchObject({ status: 400 });
    await expect(irr.startRun('b1', -3)).rejects.toMatchObject({ status: 400 });
    expect(ha.calls).toEqual([]);
    await expect(irr.logManual('b1', Number('abc'))).rejects.toMatchObject({ status: 400 });
  });

  it('lets only one start through for a bed, and logs a run once however many closes race', async () => {
    ha.calls.length = 0;
    const [a, b] = await Promise.allSettled([irr.startRun('b1', 5), irr.startRun('b1', 5)]);
    expect(a.status).toBe('fulfilled');
    expect(b.status).toBe('rejected');
    expect(ha.calls.filter(([, on]) => on)).toHaveLength(1);
    const before = irr.irrigationState().events.length;
    await Promise.all([irr.stopRun('b1'), irr.stopRun('b1')]);
    expect(irr.irrigationState().events.length).toBe(before + 1);
    expect(irr.irrigationState().active).toHaveLength(0);
  });

  it('reports a stop that could not close the valve and keeps retrying from now', async () => {
    await irr.startRun('b1', 30);
    ha.failClose = true;
    await expect(irr.stopRun('b1')).rejects.toMatchObject({ status: 502 });
    const run = irr.irrigationState().active.find((r) => r.bedId === 'b1');
    expect(run).toBeDefined();
    expect(Date.parse(run!.endsAt)).toBeLessThanOrEqual(Date.now());
    ha.failClose = false;
    await irr.stopRun('b1');
    expect(irr.irrigationState().active).toHaveLength(0);
  });
});

describe('data files', () => {
  it('falls back only for missing files; an unreadable garden refuses to load', async () => {
    expect(await readJson('nope.json', { a: 1 })).toEqual({ a: 1 });
    writeFileSync(join(dir, 'broken.json'), '{"version": 1, "beds": [');
    expect(await readJson('broken.json', 'fallback')).toBe('fallback');
    await expect(readJson('broken.json', 'fallback', { critical: true })).rejects.toThrow(/won't replace it with defaults/);
  }, 15000);
});

describe('weather & water dates', () => {
  it('asks for no archive in early January (the forecast already covers December)', async () => {
    const { fetchSeasonWeather } = await import('../src/core/weather.ts');
    const urls: string[] = [];
    const fetchFn = async (url: string) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => ({ daily: { time: [], temperature_2m_max: [], temperature_2m_min: [], precipitation_sum: [], et0_fao_evapotranspiration: [] } }) };
    };
    const day = (date: string): DailyWeather => ({ date, tMaxC: 5, tMinC: -2, precipMm: 0, et0Mm: 1, forecast: false });
    const forecast = { lat: 33, lon: -86, timezone: 'America/Chicago', utcOffsetSeconds: -21600, today: '2027-01-15', daily: [day('2026-12-16'), day('2027-01-15')], fetchedAt: '' } as WeatherBundle;
    await fetchSeasonWeather(33, -86, forecast, fetchFn);
    for (const u of urls) {
      const s = /start_date=([\d-]+)/.exec(u)![1];
      const e = /end_date=([\d-]+)/.exec(u)![1];
      expect(s <= e).toBe(true);
    }
  });

  it('counts a watering on the site’s local date', async () => {
    const { simulateWater } = await import('../src/core/water.ts');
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
    const { translateGarden } = await import('../src/core/lot.ts');
    const g = sampleGarden();
    g.site.skyPhotos = [{ id: 'p', name: 'Back bed', x: 10, y: 20, headingDeg: 0, headingSource: 'manual', width: 100, height: 50 }, { id: 'q', name: 'Unplaced', headingDeg: 0, headingSource: 'unknown', width: 100, height: 50 }];
    const t = translateGarden(g, 12, -3);
    expect(t.site.skyPhotos![0]).toMatchObject({ x: 22, y: 17 });
    expect(t.site.skyPhotos![1].x).toBeUndefined();
  });
});
