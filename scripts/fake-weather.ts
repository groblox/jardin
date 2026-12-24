// Weather that is made up but plausible, and the same every time: for tests, sandboxes and offline demos.
//
//   node scripts/fake-weather.ts /tmp/jardin-data                          # Philadelphia, today
//   node scripts/fake-weather.ts /tmp/jardin-data 39.95 -75.16 2027-03-01  # pick a "today"
//   DATA_DIR=/tmp/jardin-data node server/index.ts
//
// Run like that, it writes `weather-cache.json`, which the server serves when it can't reach Open-Meteo.
// Year-to-date and archive weather (pest degree-days, Simulate, frost estimates) stays unavailable.
// 30 past + 16 forecast days with a seasonal temperature curve, about 30% wet days, hourly temperature,
// humidity and rain, and a frost tomorrow night so that frost alerts show up.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { DailyWeather, WeatherBundle } from '../src/core/model/types.ts';

const DAY = 86_400_000;
const UTC_OFFSET = -5 * 3600;

export function syntheticWeather({ lat = 39.95, lon = -75.16, today, past = 30, ahead = 16 }: { lat?: number; lon?: number; today: string; past?: number; ahead?: number }): WeatherBundle & Required<Pick<WeatherBundle, 'hourly'>> {
  const t0 = Date.parse(`${today}T12:00:00Z`);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const daily: DailyWeather[] = [];
  const hourly = { time: [] as string[], tempC: [] as number[], rh: [] as number[], precipMm: [] as number[] };
  for (let i = -past; i < ahead; i++) {
    const date = new Date(t0 + i * DAY).toISOString().slice(0, 10);
    const dayOfYear = Math.floor((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${date.slice(0, 4)}-01-01T12:00:00Z`)) / DAY);
    const base = 12.5 - 13 * Math.cos(((dayOfYear - 15) / 365) * 2 * Math.PI) * (lat >= 0 ? 1 : -1);
    const tMax = base + 5 + (random() - 0.5) * 6;
    const tMin = i === 1 ? -1.5 : base - 5 + (random() - 0.5) * 5;
    const wet = random() < 0.3;
    const rain = wet ? +(random() * 12).toFixed(1) : 0;
    daily.push({
      date, tMaxC: +tMax.toFixed(1), tMinC: +tMin.toFixed(1), precipMm: rain, precipProb: i > 0 ? (wet ? 70 : 10) : undefined,
      et0Mm: +Math.max(0.4, 0.18 * (tMax + 5)).toFixed(2), radiationMJ: +(8 + random() * 6).toFixed(1), sunshineH: +(4 + random() * 5).toFixed(1),
      weatherCode: wet ? 61 : [0, 1, 2, 3][Math.floor(random() * 4)], forecast: date > today,
    });
    for (let h = 0; h < 24; h++) {
      const f = (1 - Math.cos(((h - 4) / 24) * 2 * Math.PI)) / 2;
      hourly.time.push(`${date}T${String(h).padStart(2, '0')}:00`);
      hourly.tempC.push(+(tMin + (tMax - tMin) * f).toFixed(1));
      hourly.rh.push(Math.round(wet ? 85 + random() * 14 : 55 + (1 - f) * 35));
      hourly.precipMm.push(wet && h > 12 && h < 18 ? +(rain / 5).toFixed(2) : 0);
    }
  }
  return { lat, lon, timezone: 'America/New_York', utcOffsetSeconds: UTC_OFFSET, today, daily, hourly, fetchedAt: new Date(t0).toISOString() };
}

/** The same weather in the form Open-Meteo sends it. */
export function asOpenMeteo(w: ReturnType<typeof syntheticWeather>) {
  const column = <K extends keyof DailyWeather>(k: K) => w.daily.map((d) => d[k] ?? null);
  return {
    timezone: w.timezone, utc_offset_seconds: w.utcOffsetSeconds,
    daily: {
      time: column('date'), temperature_2m_max: column('tMaxC'), temperature_2m_min: column('tMinC'), precipitation_sum: column('precipMm'),
      precipitation_probability_max: column('precipProb'), et0_fao_evapotranspiration: column('et0Mm'), shortwave_radiation_sum: column('radiationMJ'),
      sunshine_duration: w.daily.map((d) => (d.sunshineH ?? 0) * 3600), weather_code: column('weatherCode'),
    },
    hourly: { time: w.hourly.time, temperature_2m: w.hourly.tempC, relative_humidity_2m: w.hourly.rh, precipitation: w.hourly.precipMm },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, lat = '39.95', lon = '-75.16', today = new Date(Date.now() + UTC_OFFSET * 1000).toISOString().slice(0, 10)] = process.argv.slice(2);
  if (!dir) {
    console.error('Usage: node scripts/fake-weather.ts <dataDir> [lat] [lon] [YYYY-MM-DD]');
    process.exit(1);
  }
  const data = syntheticWeather({ lat: Number(lat), lon: Number(lon), today });
  mkdirSync(dir, { recursive: true });
  // The same key as server/integrations/weather.ts (two decimals).
  writeFileSync(`${dir}/weather-cache.json`, JSON.stringify({ key: `${data.lat.toFixed(2)},${data.lon.toFixed(2)}`, at: Date.now(), data }));
  console.log(`Wrote ${dir}/weather-cache.json: ${data.daily.length} days around ${data.today} for ${lat}, ${lon}`);
}
