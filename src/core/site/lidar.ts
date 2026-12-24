// Airborne LiDAR (USGS 3DEP) as a shade source: a height field of ground, canopy and roofs around the lot.
//
// The server reads the point cloud and sends a compact grid in local east/north metres centred on a
// lat/lon (LidarPayload). The browser projects it into the site's map frame (feet, rotated by northDeg)
// as a Heightfield and traces sun rays across it: roofs block, foliage lets light through by path length.
import type { Site } from '../model/types.ts';
import { EARTH_R, FT_PER_M, mapToLatLon, latLonToMap } from './geo.ts';
import { DEG } from '../shared/util.ts';

/** What the server sends: grids are row-major, row 0 = north edge, col 0 = west edge. */
export interface LidarPayload {
  /** Dataset name in the USGS 3DEP catalogue, e.g. "AL_11County_2_B23". */
  source: string;
  /** Flight date (YYYY-MM-DD) when the point timestamps allow it. */
  acquired: string | null;
  lat: number;
  lon: number;
  radiusM: number;
  cellM: number;
  cols: number;
  rows: number;
  /** Points per square metre over the area. */
  density: number;
  points: number;
  /** Ground elevation (m) = groundMin + int16 decimetres. */
  groundMin: number;
  ground: string;
  /** Height above ground of the highest return, decimetres (uint16). */
  top: string;
  /** Low (10th-percentile) height of above-ground returns — roughly the crown base, decimetres (uint16). */
  base: string;
  /** 1 = solid surface (roof, wall): almost every pulse came back as a single echo. */
  solid: string;
  /** Measured canopy extinction per metre of crown × 200 (uint8); absent in older caches. */
  ext?: string;
}

export interface LidarGrid extends Omit<LidarPayload, 'ground' | 'top' | 'base' | 'solid' | 'groundMin' | 'ext'> {
  ground: Float32Array;
  top: Float32Array;
  base: Float32Array;
  solid: Uint8Array;
  /** Extinction per metre of crown. */
  ext?: Float32Array;
}

/** A LiDAR grid resampled into the site's map frame (all heights in feet). */
export interface Heightfield {
  x0: number;
  y0: number;
  cell: number;
  cols: number;
  rows: number;
  ground: Float32Array;
  top: Float32Array;
  base: Float32Array;
  solid: Uint8Array;
  /** Canopy extinction per foot of crown (absent → a typical value). */
  ext?: Float32Array;
  /** Highest absolute surface (ft) — rays above it are clear. */
  maxAbs: number;
}

// ---------- encoding ----------

const toB64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b64: string) => {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

export function encodeLidar(g: LidarGrid): LidarPayload {
  const n = g.cols * g.rows;
  let gmin = Infinity;
  for (let i = 0; i < n; i++) if (g.ground[i] < gmin) gmin = g.ground[i];
  const ground = new Int16Array(n);
  const top = new Uint16Array(n);
  const base = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    ground[i] = Math.max(-32768, Math.min(32767, Math.round((g.ground[i] - gmin) * 10)));
    top[i] = Math.max(0, Math.min(65535, Math.round(g.top[i] * 10)));
    base[i] = Math.max(0, Math.min(65535, Math.round(g.base[i] * 10)));
  }
  return {
    source: g.source, acquired: g.acquired, lat: g.lat, lon: g.lon, radiusM: g.radiusM, cellM: g.cellM, cols: g.cols, rows: g.rows,
    density: g.density, points: g.points, groundMin: +gmin.toFixed(2),
    ground: toB64(new Uint8Array(ground.buffer)), top: toB64(new Uint8Array(top.buffer)), base: toB64(new Uint8Array(base.buffer)), solid: toB64(g.solid),
    ...(g.ext ? { ext: toB64(Uint8Array.from(g.ext, (v) => Math.max(0, Math.min(255, Math.round(v * 200))))) } : {}),
  };
}

export function decodeLidar(p: LidarPayload): LidarGrid {
  const n = p.cols * p.rows;
  const i16 = new Int16Array(fromB64(p.ground).buffer);
  const t16 = new Uint16Array(fromB64(p.top).buffer);
  const b16 = new Uint16Array(fromB64(p.base).buffer);
  const ground = new Float32Array(n);
  const top = new Float32Array(n);
  const base = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    ground[i] = p.groundMin + i16[i] / 10;
    top[i] = t16[i] / 10;
    base[i] = b16[i] / 10;
  }
  const { ext: extB64, ...rest } = p;
  return { ...rest, ground, top, base, solid: fromB64(p.solid), ...(extB64 ? { ext: Float32Array.from(fromB64(extB64), (v) => v / 200) } : {}) };
}

// ---------- projection into the map frame ----------

/** Resample the grid onto the site's map (feet). Cells outside the scan get flat ground and nothing on it. */
export function toHeightfield(site: Site, g: LidarGrid, cellFt = 2): Heightfield {
  const [cx, cy] = latLonToMap(site, g.lat, g.lon);
  const R = g.radiusM * FT_PER_M;
  const x0 = Math.floor(cx - R);
  const y0 = Math.floor(cy - R);
  const cols = Math.ceil((2 * R) / cellFt);
  const rows = cols;
  const n = cols * rows;
  const ground = new Float32Array(n);
  const top = new Float32Array(n);
  const base = new Float32Array(n);
  const solid = new Uint8Array(n);
  const ext = g.ext ? new Float32Array(n) : undefined;
  const kx = DEG * EARTH_R * Math.cos(g.lat * DEG);
  const ky = DEG * EARTH_R;
  const half = g.radiusM;
  // Map → lat/lon is affine over a few hundred feet, so do it once per row and step across.
  let fallback = NaN;
  let maxAbs = -Infinity;
  for (let r = 0; r < rows; r++) {
    const y = y0 + (r + 0.5) * cellFt;
    const a = mapToLatLon(site, x0 + 0.5 * cellFt, y);
    const b = mapToLatLon(site, x0 + 1.5 * cellFt, y);
    const dLat = b.lat - a.lat;
    const dLon = b.lon - a.lon;
    for (let c = 0; c < cols; c++) {
      const lat = a.lat + dLat * c;
      const lon = a.lon + dLon * c;
      const east = (lon - g.lon) * kx;
      const north = (lat - g.lat) * ky;
      const gc = Math.floor((east + half) / g.cellM);
      const gr = Math.floor((half - north) / g.cellM);
      const i = r * cols + c;
      if (gc < 0 || gr < 0 || gc >= g.cols || gr >= g.rows) {
        ground[i] = NaN;
        continue;
      }
      const k = gr * g.cols + gc;
      ground[i] = g.ground[k] * FT_PER_M;
      top[i] = g.top[k] * FT_PER_M;
      base[i] = g.base[k] * FT_PER_M;
      solid[i] = g.solid[k];
      if (ext && g.ext) ext[i] = g.ext[k] / FT_PER_M;
      if (Number.isNaN(fallback)) fallback = ground[i];
      maxAbs = Math.max(maxAbs, ground[i] + top[i]);
    }
  }
  for (let i = 0; i < n; i++) if (Number.isNaN(ground[i])) ground[i] = fallback;
  return { x0, y0, cell: cellFt, cols, rows, ground, top, base, solid, ext, maxAbs };
}

// ---------- shading ----------

/**
 * Seasonal multipliers on the measured canopy density. The scans are mostly flown around leaf-out,
 * so summer crowns are somewhat denser than measured and winter ones thinner.
 */
export const CROWN_K_LEAF_ON = 1.3;
export const CROWN_K_LEAF_OFF = 0.7;
/** Extinction per foot when a scan carries no density (≈ 20 % gets through 20 ft of leafy crown with the summer multiplier). */
const DEFAULT_EXT_FT = 0.063;
/** Things lower than this above the ground are ignored (grass, mulch, low shrubs at the start of the ray). */
const MIN_FT = 2;

export const hfIndex = (hf: Heightfield, x: number, y: number) => {
  const c = Math.floor((x - hf.x0) / hf.cell);
  const r = Math.floor((y - hf.y0) / hf.cell);
  return c < 0 || r < 0 || c >= hf.cols || r >= hf.rows ? -1 : r * hf.cols + c;
};

/** Ground under a roof (or other solid structure) in the scan — nothing can be planted there. */
export function hfSolidAt(hf: Heightfield, x: number, y: number): boolean {
  const k = hfIndex(hf, x, y);
  return k >= 0 && hf.solid[k] === 1 && hf.top[k] > 6;
}

/**
 * Fraction of the direct beam reaching (px, py) at z0 ft above the ground, marching toward the sun
 * across the height field. Terrain and solid cells block; foliage attenuates by path length.
 */
export function heightfieldTransmission(
  hf: Heightfield, px: number, py: number, z0: number,
  s: { el: number; dx: number; dy: number; tanEl: number; cosEl: number }, leaf: number,
): number {
  if (s.el <= 0) return 0;
  const k0 = hfIndex(hf, px, py);
  if (k0 < 0) return 1;
  const zStart = hf.ground[k0] + z0;
  const step = hf.cell / 2;
  const path = step / Math.max(0.05, s.cosEl);
  const fixed = hf.ext ? 0 : Math.exp(-DEFAULT_EXT_FT * leaf * path);
  let tr = 1;
  for (let d = step; ; d += step) {
    const z = zStart + d * s.tanEl;
    if (z > hf.maxAbs) return tr;
    const k = hfIndex(hf, px + s.dx * d, py + s.dy * d);
    if (k < 0) return tr;
    const gz = hf.ground[k];
    if (z < gz) return 0; // a hill in the way
    const t = hf.top[k];
    if (t < MIN_FT) continue;
    const h = z - gz;
    if (h >= t) continue;
    if (hf.solid[k]) return 0;
    if (h > Math.min(hf.base[k], t - 1)) {
      tr *= hf.ext ? Math.exp(-hf.ext[k] * leaf * path) : fixed;
      if (tr < 1e-3) return 0;
    }
  }
}
