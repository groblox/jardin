// One spot on the lot: its day, its year and the skyline it sees.
import { type ShadeSite, compileObstacles, transmission } from './transmission.ts';
import { daySamples, type SunSample } from './samples.ts';
import { PAR_PER_W } from './solar.ts';
import { DEG, mod } from '../shared/util.ts';

export interface PointDay {
  samples: { t: number; az: number; el: number; trans: number }[];
  sunHours: number;
  daylightH: number;
  dli: number;
}

export function pointDay(site: ShadeSite, x: number, y: number, z0: number, date: Date, stepMin = 10): PointDay {
  const obs = compileObstacles(site, date);
  const samples = daySamples(site, date, stepMin);
  let sun = 0;
  let e = 0;
  let diffuse = 0;
  const out = samples.map((s) => {
    const tr = transmission(x, y, z0, s, obs);
    sun += s.dtH * tr;
    e += s.dni * s.sinEl * tr * s.dtH * 3600;
    diffuse += s.dhi * s.dtH * 3600;
    return { t: s.t, az: s.az, el: s.el, trans: tr };
  });
  const daylight = samples.length * (stepMin / 60);
  e += diffuse * (0.55 + 0.45 * (daylight ? sun / daylight : 0));
  return { samples: out, sunHours: sun, daylightH: daylight, dli: (e * PAR_PER_W) / 1e6 };
}

/** Sun hours at a point on the 21st of each month. */
export function pointYear(site: ShadeSite, x: number, y: number, z0: number, year: number) {
  return Array.from({ length: 12 }, (_, m) => {
    const d = pointDay(site, x, y, z0, new Date(year, m, 21, 12), 15);
    return { month: m, sunHours: d.sunHours, daylightH: d.daylightH, dli: d.dli };
  });
}

/**
 * Obstruction "skyline" seen from a point: for each true azimuth, the highest
 * elevation angle at which something blocks the sun (like a Solar Pathfinder).
 */
export function horizonProfile(site: ShadeSite, x: number, y: number, z0: number, date: Date, azStep = 3) {
  const obs = compileObstacles(site, date);
  const out: { az: number; horizon: number; tau: number }[] = [];
  for (let az = 0; az < 360; az += azStep) {
    const mb = mod(az + site.northDeg, 360) * DEG;
    let horizon = 0;
    let tau = 1;
    for (let el = 0.5; el < 90; el += 1) {
      const s: SunSample = {
        t: 0, az, el, dx: Math.sin(mb), dy: -Math.cos(mb), tanEl: Math.tan(el * DEG),
        cosEl: Math.cos(el * DEG), sinEl: Math.sin(el * DEG), dtH: 0, dni: 0, dhi: 0,
      };
      const tr = transmission(x, y, z0, s, obs);
      if (tr < 0.99) {
        horizon = el + 0.5;
        tau = Math.min(tau, tr);
      }
    }
    out.push({ az, horizon, tau });
  }
  return out;
}
