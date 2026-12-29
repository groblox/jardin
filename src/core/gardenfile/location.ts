// The garden’s place on Earth and its frost dates, kept in step with the plan.
import type { Garden, Site } from '../model/types.ts';
import { parseIso, isoDate, addDays } from '../shared/util.ts';
import { mapToLatLon } from '../site/geo.ts';
import { distanceKm } from '../weather/weather.ts';
import { seasonFor } from '../planning/schedule.ts';
import { seasonOfDate } from '../planning/occupancy.ts';

/**
 * The weather/sun location must be the lot itself. Older versions could place the aerial photo
 * (geo) somewhere new while lat/lon stayed at the previous (sample) location.
 */
export function syncLocation(site: Site): Site {
  if (!site.geo) return site;
  const c = mapToLatLon(site, site.widthFt / 2, site.depthFt / 2);
  if (distanceKm(c, site) <= 1) return site;
  return { ...site, lat: +c.lat.toFixed(5), lon: +c.lon.toFixed(5) };
}

/**
 * New frost dates, with every planned (not yet planted) crop of this season or later moved by the
 * same amount — spring plantings by the change in last frost, fall ones by the change in first
 * frost — so sowing, seed-starting and plant-out dates stay right for the new dates.
 */
export function withFrostDates(g: Garden, patch: Partial<Pick<Site, 'lastFrost' | 'firstFrost' | 'frostAt'>>, today = new Date()): { garden: Garden; moved: number } {
  const site = { ...g.site, ...patch };
  const current = seasonOfDate(g.site, today);
  const todayIso = isoDate(today);
  let moved = 0;
  const beds = g.beds.map((b) => ({
    ...b,
    plantings: b.plantings.map((pl) => {
      if (pl.plantedOn || pl.removedOn || !pl.plannedOn || pl.season < current) return pl;
      const was = seasonFor(g.site, pl.season);
      const now = seasonFor(site, pl.season);
      const mid = (was.lastFrost.getTime() + was.firstFrost.getTime()) / 2;
      const d = parseIso(pl.plannedOn);
      const shift = d.getTime() < mid ? now.lastFrost.getTime() - was.lastFrost.getTime() : now.firstFrost.getTime() - was.firstFrost.getTime();
      const days = Math.round(shift / 86400000);
      if (!days) return pl;
      const to = isoDate(addDays(d, days));
      moved++;
      return { ...pl, plannedOn: to < todayIso ? todayIso : to };
    }),
  }));
  return { garden: { ...g, site, beds }, moved };
}
