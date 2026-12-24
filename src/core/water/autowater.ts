// The automatic-watering decision, once a day per bed inside its morning window. The server asks this and
// then acts; nothing here opens anything.
import type { BedIrrigation, DailyWeather } from '../model/types.ts';
import { mmToIn } from '../shared/util.ts';
import type { WaterRecommendation } from './balance.ts';

export type AutoDecision =
  /** Outside the window, or today is already decided. */
  | { action: 'wait' }
  | { action: 'not-needed' | 'skipped'; message: string }
  | { action: 'water'; minutes: number };

export interface AutoInput {
  irrigation: BedIrrigation;
  rec: WaterRecommendation;
  weather: { daily: DailyWeather[]; today: string; utcOffsetSeconds: number };
  nowMs: number;
  /** The date this bed was last decided on. */
  lastDecided?: string;
}

/** Whether an hour lies in a window that may run past midnight. */
export const inWindow = (hour: number, start: number, end: number): boolean => (start <= end ? hour >= start && hour < end : hour >= start || hour < end);

/** Rain on the way today and tomorrow, inches, each day weighted by how likely it is. */
export function expectedRainIn(daily: DailyWeather[], today: string): number {
  return mmToIn(daily.filter((d) => d.date >= today).slice(0, 2).reduce((s, d) => s + d.precipMm * ((d.precipProb ?? 100) / 100), 0));
}

export function decideWatering({ irrigation, rec, weather, nowMs, lastDecided }: AutoInput): AutoDecision {
  const hour = new Date(nowMs + weather.utcOffsetSeconds * 1000).getUTCHours();
  if (lastDecided === weather.today || !inWindow(hour, irrigation.windowStartHour, irrigation.windowEndHour)) return { action: 'wait' };
  if (rec.action !== 'water-now') return { action: 'not-needed', message: rec.message };
  const rain = expectedRainIn(weather.daily, weather.today);
  if (rain >= irrigation.rainSkipIn) return { action: 'skipped', message: `Dry, but ${rain.toFixed(2)}" of rain expected — skipping` };
  if (rec.minutes < 1) return { action: 'not-needed', message: 'Calculated runtime under a minute' };
  return { action: 'water', minutes: rec.minutes };
}
