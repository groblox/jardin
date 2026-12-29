// Open-Meteo, with a memory: an hour for the forecast, a day for the season so far, for good for past
// years. When the service is down, the last forecast stands in rather than failing the watering.
import { fetchArchive, fetchForecast, fetchSeasonWeather, type SeasonWeather } from '../../src/core/weather/weather.ts';
import type { DailyWeather, WeatherBundle } from '../../src/core/model/types.ts';
import { badGateway, messageOf } from '../http/errors.ts';
import type { JsonFiles } from '../storage/files.ts';

const FORECAST_TTL_MS = 60 * 60_000;
const LAST_FORECAST = 'weather-cache.json';

export type Weather = ReturnType<typeof createWeather>;

export function createWeather({ files, fetchFn, now }: { files: JsonFiles; fetchFn: typeof fetch; now: () => number }) {
  const forecasts = new Map<string, { at: number; data: WeatherBundle }>();
  const seasons = new Map<string, { day: string; data: SeasonWeather }>();
  const key = (lat: number, lon: number) => `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const get = (url: string) => fetchFn(url, { signal: AbortSignal.timeout(20_000) });
  const failed = (e: unknown) => badGateway(`The weather service didn’t answer (${messageOf(e)}). Try again in a few minutes.`);

  async function forecast(lat: number, lon: number): Promise<WeatherBundle> {
    const k = key(lat, lon);
    const hit = forecasts.get(k);
    if (hit && now() - hit.at < FORECAST_TTL_MS) return hit.data;
    try {
      const data = await fetchForecast(lat, lon, get, new Date(now()));
      forecasts.set(k, { at: now(), data });
      await files.write(LAST_FORECAST, { key: k, at: now(), data });
      return data;
    } catch (e) {
      if (hit) return hit.data;
      const disk = await files.read<{ key: string; data: WeatherBundle } | null>(LAST_FORECAST, null);
      if (disk?.key === k) return disk.data;
      throw failed(e);
    }
  }

  return {
    forecast,

    async archive(lat: number, lon: number, start: string, end: string): Promise<DailyWeather[]> {
      const name = `archive-${key(lat, lon)}-${start}-${end}.json`.replace(/[^a-z0-9.,-]/gi, '_');
      const cached = await files.read<DailyWeather[] | null>(name, null);
      if (cached) return cached;
      const data = await fetchArchive(lat, lon, start, end, get).catch((e) => {
        throw failed(e);
      });
      await files.write(name, data);
      return data;
    },

    /** The season so far and the forecast, day by day. */
    async season(lat: number, lon: number): Promise<SeasonWeather> {
      const fc = await forecast(lat, lon);
      const k = key(lat, lon);
      const hit = seasons.get(k);
      if (hit?.day === fc.today) {
        // Splice in the freshest forecast.
        const first = fc.daily[0]?.date ?? fc.today;
        return { ...hit.data, days: [...hit.data.days.filter((d) => d.date < first), ...fc.daily] };
      }
      const data = await fetchSeasonWeather(lat, lon, fc, get).catch((e) => {
        throw failed(e);
      });
      seasons.set(k, { day: fc.today, data });
      return data;
    },
  };
}
