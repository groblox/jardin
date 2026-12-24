// The world outside Jardin, made up: Home Assistant, the weather service, and nothing else. Any other
// address is "unreachable", so no test can touch a real service.
import { createFakeHa } from '../../scripts/fake-ha.ts';
import { asOpenMeteo, syntheticWeather } from '../../scripts/fake-weather.ts';
import { fakeClock } from './clock.ts';

export const HA_URL = 'http://ha.example';
export const HA_TOKEN = 'a-very-secret-token';

export function createOutside(now: string | number = '2027-06-15T12:00:00Z') {
  const clock = fakeClock(now);
  const ha = createFakeHa({ token: HA_TOKEN, now: clock.now });
  const outside = {
    clock,
    ha,
    weather: { offline: false },
    /** Every address asked for. */
    requests: [] as string[],
    fetchFn: (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      outside.requests.push(url);
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
      if (url.startsWith(HA_URL) && !ha.offline) {
        const headers = new Headers(init.headers);
        const { status, json: data } = ha.answer(init.method ?? 'GET', url.slice(HA_URL.length), String(init.body ?? ''), headers.get('authorization') ?? undefined);
        return json(data, status);
      }
      if (url.startsWith('http://web-page.example')) return new Response('<html>Hello</html>');
      if (url.includes('.open-meteo.com/') && !outside.weather.offline) {
        const q = new URL(url).searchParams;
        const [lat, lon] = [Number(q.get('latitude')), Number(q.get('longitude'))];
        const start = q.get('start_date');
        const today = new Date(clock.now() - 5 * 3_600_000).toISOString().slice(0, 10);
        if (!start) return json(asOpenMeteo(syntheticWeather({ lat, lon, today })));
        const days = Math.round((Date.parse(q.get('end_date')!) - Date.parse(start)) / 86_400_000) + 1;
        return json(asOpenMeteo(syntheticWeather({ lat, lon, today: start, past: 0, ahead: days })));
      }
      throw new TypeError('fetch failed');
    }) as typeof fetch,
  };
  return outside;
}

export type OutsideWorld = ReturnType<typeof createOutside>;
