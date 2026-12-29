// The sun through a day or a season, as samples to add up.
import type { Site } from '../model/types.ts';
import { sunPosition, clearSky, solarDayStart } from './solar.ts';
import { DEG, monthDay } from '../shared/util.ts';

export interface SunSample {
  t: number;
  az: number;
  el: number;
  /** Unit vector toward the sun in map coordinates (y down). */
  dx: number;
  dy: number;
  tanEl: number;
  cosEl: number;
  sinEl: number;
  dtH: number;
  dni: number;
  dhi: number;
}

export function sunSample(t: number, site: Site, dtH: number): SunSample {
  const p = sunPosition(new Date(t), site.lat, site.lon);
  const mb = (p.azimuth + site.northDeg) * DEG;
  const el = p.elevation;
  const cs = clearSky(el);
  return {
    t,
    az: p.azimuth,
    el,
    dx: Math.sin(mb),
    dy: -Math.cos(mb),
    tanEl: Math.tan(Math.max(el, 0.01) * DEG),
    cosEl: Math.cos(el * DEG),
    sinEl: Math.sin(Math.max(el, 0) * DEG),
    dtH,
    dni: cs.dni,
    dhi: cs.dhi,
  };
}

/** Daytime samples for a local calendar date. */
export function daySamples(site: Site, date: Date, stepMin = 10): SunSample[] {
  const start = solarDayStart(date.getFullYear(), date.getMonth(), date.getDate(), site.lon).getTime();
  const out: SunSample[] = [];
  const dt = stepMin * 60000;
  for (let t = start + dt / 2; t < start + 86400000; t += dt) {
    const s = sunSample(t, site, stepMin / 60);
    if (s.el > 0) out.push(s);
  }
  return out;
}

/** Evenly spaced dates through the frost-free season (wraps the new year in the southern hemisphere). */
export function growingSeasonDates(site: Site, year: number, count = 8): Date[] {
  const start = monthDay(year, site.lastFrost);
  let end = monthDay(year, site.firstFrost);
  if (end <= start) end = monthDay(year + 1, site.firstFrost);
  const span = end.getTime() - start.getTime();
  return Array.from({ length: count }, (_, i) => new Date(start.getTime() + (span * (i + 0.5)) / count));
}

export type SunPeriod = 'season' | 'summer-solstice' | 'equinox' | 'winter-solstice' | 'year' | 'date';

export function periodDates(site: Site, period: SunPeriod, year: number, date?: Date): Date[] {
  const south = site.lat < 0;
  switch (period) {
    case 'season':
      return growingSeasonDates(site, year, 8);
    case 'summer-solstice':
      return [new Date(year, south ? 11 : 5, 21, 12)];
    case 'winter-solstice':
      return [new Date(year, south ? 5 : 11, 21, 12)];
    case 'equinox':
      return [new Date(year, 2, 20, 12)];
    case 'year':
      return Array.from({ length: 12 }, (_, m) => new Date(year, m, 21, 12));
    case 'date':
      return [date ?? new Date()];
  }
}
