// The Today hero's background wash: today's weather when it says something (frost, rain, a clear sky),
// otherwise the season. styles.css maps each mood to a tint.
import type { DailyWeather } from '../model/types.ts';

export type HeroMood = 'frost' | 'rain' | 'clear' | 'spring' | 'summer' | 'autumn' | 'winter';

/** WMO weather codes: drizzle, rain, freezing rain, showers, thunderstorms. */
const WET = (c: number) => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
/** Snow and snow showers. */
const SNOW = (c: number) => (c >= 71 && c <= 77) || c === 85 || c === 86;

export function seasonOf(month: number, lat: number): 'spring' | 'summer' | 'autumn' | 'winter' {
  const m = lat >= 0 ? month : (month + 6) % 12;
  return m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter';
}

/** `month` 0–11 of the garden's date; `day` is today's forecast row, if there is one. */
export function heroMood(day: DailyWeather | undefined, month: number, lat: number): HeroMood {
  if (day) {
    const code = day.weatherCode ?? -1;
    if (day.tMinC <= 0 || SNOW(code)) return 'frost';
    if (WET(code) || (day.precipProb ?? 0) >= 60) return 'rain';
    if (code === 0 || code === 1) return 'clear';
  }
  return seasonOf(month, lat);
}
