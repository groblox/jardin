// Daily soil-water balance (FAO-56 single crop coefficient, root-zone depletion method).
import { tawMm, bedMad, bedKc, gallonsForDepth, minutesForDepth, sensorToFraction, etScaleFor } from './soilwater.ts';
import type { Bed, DailyWeather, IrrigationEvent } from '../model/types.ts';
import { clamp, parseIso, mmToIn, isoDate } from '../shared/util.ts';

export interface WaterDay {
  date: string;
  forecast: boolean;
  et0: number;
  kc: number;
  etc: number;
  rain: number;
  effRain: number;
  irrigation: number;
  /** End-of-day root-zone depletion, mm. */
  depletion: number;
  /** End-of-day fraction of available water remaining (1 = full). */
  available: number;
  drainage: number;
  stress: boolean;
  sensor?: boolean;
}

export interface WaterRecommendation {
  action: 'water-now' | 'water-soon' | 'ok' | 'rain-expected';
  date?: string;
  depthMm: number;
  gallons: number;
  minutes: number;
  message: string;
}

export interface WaterSimOptions {
  /** Scale ET by relative light (shaded beds dry slower). 1 = open sky. */
  etScale?: number;
  /** Assimilated soil moisture: available-water fraction measured on a date. */
  sensor?: { date: string; fraction: number };
  startAvailable?: number;
  today?: string;
  /** The site's UTC offset (from the weather), so a watering is counted on the site's local date. */
  utcOffsetSeconds?: number;
}

export function simulateWater(bed: Bed, weather: DailyWeather[], events: IrrigationEvent[], opts: WaterSimOptions = {}) {
  const taw = tawMm(bed);
  const raw = bedMad(bed, opts.today ? parseIso(opts.today) : new Date()) * taw;
  const etScale = opts.etScale ?? 1;
  const irrByDate = new Map<string, number>();
  for (const e of events) {
    // A corrupt event (NaN depth or time) would poison the whole balance; skip it.
    if (e.bedId !== bed.id || !Number.isFinite(e.depthMm) || !Number.isFinite(Date.parse(e.start))) continue;
    const d = opts.utcOffsetSeconds != null ? new Date(Date.parse(e.start) + opts.utcOffsetSeconds * 1000).toISOString().slice(0, 10) : isoDate(new Date(e.start));
    irrByDate.set(d, (irrByDate.get(d) ?? 0) + e.depthMm);
  }
  let D = (1 - (opts.startAvailable ?? 0.7)) * taw;
  const days: WaterDay[] = [];
  for (const w of weather) {
    const date = parseIso(w.date);
    const kc = bedKc(bed, date);
    const etc = w.et0Mm * kc * etScale;
    const rainExp = w.forecast && w.precipProb != null ? w.precipMm * (w.precipProb / 100) : w.precipMm;
    const effRain = rainExp < 1 ? 0 : rainExp * 0.9;
    const irr = irrByDate.get(w.date) ?? 0;
    let next = D + etc - effRain - irr;
    let drainage = 0;
    if (next < 0) {
      drainage = -next;
      next = 0;
    }
    D = clamp(next, 0, taw);
    let sensor = false;
    if (opts.sensor && opts.sensor.date === w.date) {
      D = clamp((1 - opts.sensor.fraction) * taw, 0, taw);
      sensor = true;
    }
    days.push({
      date: w.date, forecast: w.forecast, et0: w.et0Mm, kc, etc, rain: w.precipMm, effRain, irrigation: irr,
      depletion: D, available: 1 - D / taw, drainage, stress: D > bedMad(bed, date) * taw, sensor,
    });
  }
  return { taw, raw, days };
}

export function recommend(bed: Bed, sim: ReturnType<typeof simulateWater>, today: string): WaterRecommendation {
  const idx = sim.days.findIndex((d) => d.date === today);
  const todayDay = idx >= 0 ? sim.days[idx] : sim.days[sim.days.length - 1];
  const mk = (action: WaterRecommendation['action'], depth: number, message: string, date?: string): WaterRecommendation => ({
    action, date, depthMm: depth, gallons: gallonsForDepth(bed, depth), minutes: minutesForDepth(bed, depth), message,
  });
  if (!todayDay) return mk('ok', 0, 'No weather data yet');
  // Use start-of-day depletion: yesterday's end + today's demand (watering in the morning).
  // A live sensor reading today is the truth; otherwise project from yesterday's end-of-day state.
  const prev = idx > 0 ? sim.days[idx - 1].depletion : todayDay.depletion;
  const projected = todayDay.sensor ? todayDay.depletion : Math.min(sim.taw, prev + todayDay.etc);
  // Rain expected today or in the next two days (probability-weighted) can stand in for watering.
  const rainNext = sim.days.slice(Math.max(0, idx), idx + 3).reduce((s, d) => s + d.effRain, 0);
  if (projected >= sim.raw) {
    if (rainNext >= projected * 0.7) return mk('rain-expected', 0, `Soil is dry but ~${mmToIn(rainNext).toFixed(2)}" of rain is expected — hold off`);
    return mk('water-now', projected, `Root zone is ${Math.round((projected / sim.taw) * 100)}% depleted — water today`);
  }
  const future = sim.days.slice(idx + 1).find((d) => d.depletion >= sim.raw);
  if (future) return mk('water-soon', future.depletion, `Next watering needed around ${future.date}`, future.date);
  return mk('ok', 0, 'Soil moisture is fine for the forecast period');
}

/** One-stop evaluation shared by the UI and the irrigation controller. */
export function evaluateBed(
  bed: Bed,
  weather: { daily: DailyWeather[]; today: string; utcOffsetSeconds?: number },
  events: IrrigationEvent[],
  reading?: number | null,
) {
  const sensorFraction = reading != null && Number.isFinite(reading) ? sensorToFraction(bed, reading) : undefined;
  const sim = simulateWater(bed, weather.daily, events, {
    today: weather.today,
    utcOffsetSeconds: weather.utcOffsetSeconds,
    etScale: etScaleFor(bed),
    sensor: sensorFraction != null ? { date: weather.today, fraction: sensorFraction } : undefined,
  });
  const rec = recommend(bed, sim, weather.today);
  return { sim, rec, sensorFraction };
}
