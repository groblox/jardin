// Raw LiDAR points → a grid of ground, canopy top, crown base, density and solid roofs (see
// src/core/site/lidar.ts for the format and how shade uses it).
import type { LidarGrid } from '../../../src/core/site/lidar.ts';
import { EARTH_R, fromMercator } from '../../../src/core/site/geo.ts';
import { DEG } from '../../../src/core/shared/util.ts';
import type { LidarPoint } from './points.ts';

const CELL_M = 0.6;

/** Build the grid (see LidarPayload) from raw points. Exported for tests. */
export function gridFromPoints(pts: LidarPoint[], lat: number, lon: number, radiusM: number, source: string): LidarGrid {
  const cols = Math.ceil((2 * radiusM) / CELL_M);
  const rows = cols;
  const n = cols * rows;
  const kx = DEG * EARTH_R * Math.cos(lat * DEG);
  const ky = DEG * EARTH_R;
  const cellOf = (p: LidarPoint) => {
    const ll = fromMercator(p.x, p.y);
    const c = Math.floor(((ll.lon - lon) * kx + radiusM) / CELL_M);
    const r = Math.floor((radiusM - (ll.lat - lat) * ky) / CELL_M);
    return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c;
  };
  const cell = new Int32Array(pts.length);
  pts.forEach((p, i) => (cell[i] = cellOf(p)));

  // Ground: mean of ground-classified returns; holes (under roofs, dense canopy) filled from neighbours.
  const gSum = new Float64Array(n);
  const gN = new Uint16Array(n);
  let groundPts = 0;
  pts.forEach((p, i) => {
    if (p.cls !== 2 || cell[i] < 0) return;
    gSum[cell[i]] += p.z;
    gN[cell[i]]++;
    groundPts++;
  });
  if (!groundPts) throw new Error('This LiDAR dataset has no ground-classified points here');
  let ground = new Float32Array(n).fill(NaN);
  for (let k = 0; k < n; k++) if (gN[k]) ground[k] = gSum[k] / gN[k];
  for (let pass = 0; pass < 400; pass++) {
    let holes = 0;
    const next = ground.slice();
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const k = r * cols + c;
        if (!Number.isNaN(ground[k])) continue;
        let s = 0, m = 0;
        if (r > 0 && !Number.isNaN(ground[k - cols])) (s += ground[k - cols]), m++;
        if (r < rows - 1 && !Number.isNaN(ground[k + cols])) (s += ground[k + cols]), m++;
        if (c > 0 && !Number.isNaN(ground[k - 1])) (s += ground[k - 1]), m++;
        if (c < cols - 1 && !Number.isNaN(ground[k + 1])) (s += ground[k + 1]), m++;
        if (m) next[k] = s / m;
        else holes++;
      }
    ground = next;
    if (!holes) break;
  }

  // Above-ground returns (noise classes 7 and 18 dropped).
  const top = new Float32Array(n);
  const nonG = new Uint16Array(n);
  const multi = new Uint16Array(n);
  const hs = new Map<number, number[]>();
  const gps: number[] = [];
  pts.forEach((p, i) => {
    const k = cell[i];
    if (k < 0 || p.cls === 7 || p.cls === 18) return;
    if (Number.isFinite(p.gps) && i % 50 === 0) gps.push(p.gps);
    if (p.cls === 2) return;
    const h = p.z - ground[k];
    if (h < 0.6) return;
    nonG[k]++;
    if (p.nret > 1) multi[k]++;
    if (h > top[k]) top[k] = h;
    const a = hs.get(k);
    if (a) a.push(h);
    else hs.set(k, [h]);
  });
  for (const a of hs.values()) a.sort((x, y) => x - y);

  // Crown base: pool the 3×3 neighbourhood (one cell holds only a few returns) and look for the
  // trunk zone — the biggest vertical gap (≥ 2.5 m) below 70 % of the local top. Shrubs and trunks
  // under a tree no longer drag the "foliage" down to the ground. No gap → 10th percentile.
  const base = new Float32Array(n);
  for (const k of hs.keys()) {
    const r = (k / cols) | 0;
    const c = k - r * cols;
    const pool: number[] = [];
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
        const a = hs.get(rr * cols + cc);
        if (a) pool.push(...a);
      }
    pool.sort((x, y) => x - y);
    const limit = top[k] * 0.7;
    let best = 0, b = pool[Math.floor(pool.length * 0.1)];
    for (let i = 1; i < pool.length; i++) {
      const gap = pool[i] - pool[i - 1];
      if (gap >= 2.5 && pool[i] <= limit && gap > best && pool.length - i >= 3) {
        best = gap;
        b = pool[i];
      }
    }
    base[k] = Math.min(b, top[k]);
  }

  // Canopy density from the laser itself: the share of returns stopped above the ground in the 3×3
  // neighbourhood is the column's interception, so Beer–Lambert gives an extinction per metre of crown:
  // k = −ln(1 − interception) / crown depth. Open pines come out low, dense oaks high.
  const ext = new Float32Array(n);
  for (const k of hs.keys()) {
    const r = (k / cols) | 0;
    const c = k - r * cols;
    let v = 0, gr = 0;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
        v += nonG[rr * cols + cc];
        gr += gN[rr * cols + cc];
      }
    const ic = Math.min(0.97, v / Math.max(1, v + gr));
    ext[k] = -Math.log(1 - ic) / Math.max(1.5, top[k] - base[k]);
  }

  // Roofs: one echo per pulse (foliage usually gives several) AND a thin, flat layer of returns,
  // below ~18 m, with most neighbours alike. Bare winter treetops also return single echoes,
  // but they're tall, scattered and spread vertically, so they stay foliage.
  const cand = new Uint8Array(n);
  for (const [k, a] of hs) {
    if (nonG[k] < 3 || multi[k] / nonG[k] >= 0.12 || top[k] <= 1.8 || top[k] > 18) continue;
    const spread = a[Math.floor(a.length * 0.9)] - a[Math.floor(a.length * 0.1)];
    if (spread < 1.5) cand[k] = 1;
  }
  const solid = new Uint8Array(n);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      if (!cand[k]) continue;
      let m = 0;
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && cc >= 0 && rr < rows && cc < cols && cand[rr * cols + cc]) m++;
        }
      if (m >= 4) solid[k] = 1;
    }

  // Adjusted standard GPS time (seconds since 1980-01-06 minus 1e9) dates the flight; GPS week time can't.
  gps.sort((a, b) => a - b);
  const med = gps[Math.floor(gps.length / 2)];
  const acquired = med > 1e6 ? new Date(Date.UTC(1980, 0, 6) + (med + 1e9) * 1000).toISOString().slice(0, 10) : null;
  const inside = pts.reduce((s, _p, i) => s + (cell[i] >= 0 ? 1 : 0), 0);
  return { source, acquired, lat, lon, radiusM, cellM: CELL_M, cols, rows, density: +(inside / (2 * radiusM) ** 2).toFixed(1), points: inside, ground, top, base, solid, ext };
}
