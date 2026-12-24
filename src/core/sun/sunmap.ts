// Sunlight added up over the whole lot, for a day or a season, and the live shadow at one moment.
import { type ShadeSite, compileObstacles, isBlockedGround, transmission } from './transmission.ts';
import { daySamples, type SunSample, sunSample } from './samples.ts';
import type { Site } from '../model/types.ts';
import { PAR_PER_W } from './solar.ts';

export interface SunMap {
  cols: number;
  rows: number;
  cellFt: number;
  /** Average hours of direct sun per day. */
  sunHours: Float32Array;
  /** Average clear-sky daily light integral, mol/m²/day. */
  dli: Float32Array;
  /** 1 where the ground is covered (building footprint, tree trunk). */
  blocked: Uint8Array;
  /** Hours the sun is above the horizon (averaged) — the unobstructed maximum. */
  maxSunHours: number;
  /** Clear-sky DLI on an unobstructed spot. */
  openDli: number;
  dates: string[];
}

export function chooseCellFt(site: Site, maxCells = 12000): number {
  const area = site.widthFt * site.depthFt;
  const raw = Math.sqrt(area / maxCells);
  for (const c of [0.5, 1, 2, 3, 4, 5, 10]) if (c >= raw) return c;
  return 10;
}

/** Accumulate sunlight over a set of calendar dates (averaged per day). */
export function computeSunMap(
  site: ShadeSite,
  dates: Date[],
  opts: { cellFt?: number; stepMin?: number; z0Ft?: number; onProgress?: (f: number) => void } = {},
): SunMap {
  const cellFt = opts.cellFt ?? chooseCellFt(site);
  const z0 = opts.z0Ft ?? 1;
  const cols = Math.max(1, Math.ceil(site.widthFt / cellFt));
  const rows = Math.max(1, Math.ceil(site.depthFt / cellFt));
  const n = cols * rows;
  const sunHours = new Float32Array(n);
  const energy = new Float32Array(n); // J/m² of PAR-equivalent global irradiance
  const blocked = new Uint8Array(n);
  let maxSun = 0;
  let openE = 0;

  const obs0 = compileObstacles(site, dates[0] ?? new Date());
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) blocked[r * cols + c] = isBlockedGround((c + 0.5) * cellFt, (r + 0.5) * cellFt, obs0) ? 1 : 0;

  dates.forEach((date, di) => {
    const obs = compileObstacles(site, date);
    const samples = daySamples(site, date, opts.stepMin ?? 10);
    const dayDirect = new Float32Array(n);
    let dayMax = 0;
    for (const s of samples) {
      dayMax += s.dtH;
      const sec = s.dtH * 3600;
      openE += (s.dni * s.sinEl + s.dhi) * sec;
      const beam = s.dni * s.sinEl * sec;
      for (let r = 0; r < rows; r++) {
        const y = (r + 0.5) * cellFt;
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          if (blocked[i]) continue;
          const tr = transmission((c + 0.5) * cellFt, y, z0, s, obs);
          if (tr > 0) {
            sunHours[i] += s.dtH * tr;
            dayDirect[i] += s.dtH * tr;
            energy[i] += beam * tr;
          }
        }
      }
    }
    // Diffuse light: approximate sky-view loss using how obstructed the cell was today.
    let dayDiffuse = 0;
    for (const s of samples) dayDiffuse += s.dhi * s.dtH * 3600;
    for (let i = 0; i < n; i++) {
      if (blocked[i]) continue;
      const openFrac = dayMax > 0 ? dayDirect[i] / dayMax : 0;
      energy[i] += dayDiffuse * (0.55 + 0.45 * openFrac);
    }
    maxSun += dayMax;
    opts.onProgress?.((di + 1) / dates.length);
  });

  const k = 1 / Math.max(1, dates.length);
  const dli = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    sunHours[i] *= k;
    dli[i] = (energy[i] * k * PAR_PER_W) / 1e6;
  }
  return {
    cols,
    rows,
    cellFt,
    sunHours,
    dli,
    blocked,
    maxSunHours: maxSun * k,
    openDli: (openE * k * PAR_PER_W) / 1e6,
    dates: dates.map((d) => d.toISOString().slice(0, 10)),
  };
}

/** Transmission grid at one instant — used to draw live shadows. */
export function instantShade(site: ShadeSite, t: Date, cellFt: number, z0 = 1): { cols: number; rows: number; trans: Float32Array; sample: SunSample } {
  const cols = Math.max(1, Math.ceil(site.widthFt / cellFt));
  const rows = Math.max(1, Math.ceil(site.depthFt / cellFt));
  const obs = compileObstacles(site, t);
  const s = sunSample(t.getTime(), site, 0);
  const trans = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) trans[r * cols + c] = transmission((c + 0.5) * cellFt, (r + 0.5) * cellFt, z0, s, obs);
  return { cols, rows, trans, sample: s };
}

export function sunCategory(hours: number): { label: string; color: string } {
  if (hours >= 8) return { label: 'Full sun (8h+)', color: '#f59e0b' };
  if (hours >= 6) return { label: 'Full sun (6–8h)', color: '#fbbf24' };
  if (hours >= 4) return { label: 'Part sun (4–6h)', color: '#a3c46c' };
  if (hours >= 2) return { label: 'Part shade (2–4h)', color: '#5b8f6b' };
  return { label: 'Shade (<2h)', color: '#3f5560' };
}

/**
 * The site's sun-map inputs as a string: the map is recomputed only when this changes. The photo
 * underlay, lot outline and name don't cast shade, nor do sky photos (they are per-bed measurements,
 * applied to the bed analysis). The map frame (geo) only matters when a LiDAR scan supplies the shade,
 * as does the scan's projected height grid (`hfVersion`).
 */
export function sunInputsKey(site: Site, hfVersion: number): string {
  const scan = site.shadeSource === 'lidar';
  return JSON.stringify({ ...site, geo: scan ? site.geo : undefined, underlay: undefined, boundary: undefined, name: undefined, skyPhotos: undefined, hf: scan ? hfVersion : 0 });
}
