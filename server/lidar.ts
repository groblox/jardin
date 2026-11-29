// USGS 3DEP airborne LiDAR → a compact height grid around a point.
// Datasets are Entwine Point Tiles (EPT) in the public AWS bucket; we read only the octree nodes
// over the requested area, decode them with laz-perf, and build ground / canopy-top / crown-base /
// solid-roof rasters (see src/core/lidar.ts for the format and how shade uses it).
import { createLazPerf } from 'laz-perf';
import { encodeLidar, type LidarGrid, type LidarPayload } from '../src/core/lidar.ts';
import { fromMercator, toMercator, EARTH_R } from '../src/core/geo.ts';
import { DEG } from '../src/core/util.ts';
import { readJson, writeJson } from './store.ts';

const INDEX_URL = process.env.LIDAR_INDEX_URL ?? 'https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson';
const CELL_M = 0.6;

interface IndexEntry {
  name: string;
  url: string;
  count: number;
  bbox: [number, number, number, number];
  polys: number[][][][];
}

let indexP: Promise<IndexEntry[]> | null = null;

async function loadIndex(): Promise<IndexEntry[]> {
  const cached = await readJson<{ at: string; entries: IndexEntry[] } | null>('lidar-index.json', null);
  if (cached && Date.now() - Date.parse(cached.at) < 30 * 86400000) return cached.entries;
  const res = await fetch(INDEX_URL, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`USGS LiDAR catalogue: HTTP ${res.status}`);
  const fc = (await res.json()) as { features: { properties: { name: string; url: string; count: number }; geometry: { type: string; coordinates: any } }[] };
  const entries = fc.features.map((f) => {
    const polys: number[][][][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of polys) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { name: f.properties.name, url: f.properties.url, count: f.properties.count, bbox: [x0, y0, x1, y1] as IndexEntry['bbox'], polys };
  });
  await writeJson('lidar-index.json', { at: new Date().toISOString(), entries });
  return entries;
}

const inRing = (x: number, y: number, ring: number[][]) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/** Year a dataset was flown, from its name ("…_2013_…", "…_B23"). */
const nameYear = (n: string) => Math.max(0, ...[...n.matchAll(/(?:^|_)((?:19|20)\d{2})(?=_|$)/g)].map((m) => +m[1]), ...[...n.matchAll(/_B(\d{2})$/g)].map((m) => 2000 + +m[1]));

/** Datasets covering the point, newest first. */
export async function lidarDatasets(lat: number, lon: number) {
  indexP ??= loadIndex().catch((e) => {
    indexP = null;
    throw e;
  });
  const idx = await indexP;
  return idx
    .filter((e) => lon >= e.bbox[0] && lon <= e.bbox[2] && lat >= e.bbox[1] && lat <= e.bbox[3] && e.polys.some((p) => inRing(lon, lat, p[0]) && !p.slice(1).some((h) => inRing(lon, lat, h))))
    .map((e) => ({ name: e.name, url: e.url, count: e.count, year: nameYear(e.name) || null }))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.count - a.count);
}

async function getJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${url.split('/').slice(-2).join('/')}: HTTP ${res.status}`);
  return res.json() as Promise<any>;
}
async function getBytes(url: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      if (attempt >= 2) throw e;
    }
  }
}

let lazP: ReturnType<typeof createLazPerf> | null = null;

interface Pt { x: number; y: number; z: number; cls: number; nret: number; gps: number }

/** Read every point inside a Mercator box from an EPT dataset. */
async function readEpt(base: string, box: [number, number, number, number]): Promise<Pt[]> {
  const ept = await getJson(base + 'ept.json');
  if (String(ept.srs?.horizontal) !== '3857') throw new Error(`Unsupported LiDAR projection (EPSG:${ept.srs?.horizontal})`);
  const [bx0, by0, , bx1] = ept.bounds as number[];
  const hier: Record<string, number> = {};
  const loaded = new Set<string>();
  const loadHier = async (key: string) => {
    if (loaded.has(key)) return;
    loaded.add(key);
    Object.assign(hier, await getJson(`${base}ept-hierarchy/${key}.json`));
  };
  await loadHier('0-0-0-0');
  const nodes: string[] = [];
  const visit = async (d: number, x: number, y: number, z: number): Promise<void> => {
    const key = `${d}-${x}-${y}-${z}`;
    if (!(key in hier)) return;
    const size = (bx1 - bx0) / 2 ** d;
    const nx0 = bx0 + x * size;
    const ny0 = by0 + y * size;
    if (nx0 > box[2] || nx0 + size < box[0] || ny0 > box[3] || ny0 + size < box[1]) return;
    if (hier[key] === -1) await loadHier(key);
    if (hier[key] > 0) nodes.push(key);
    for (const dx of [0, 1]) for (const dy of [0, 1]) for (const dz of [0, 1]) await visit(d + 1, 2 * x + dx, 2 * y + dy, 2 * z + dz);
  };
  await visit(0, 0, 0, 0);
  if (nodes.length > 400) throw new Error('Too much LiDAR data for this area; try a smaller radius');

  lazP ??= createLazPerf();
  const L = await lazP;
  const pts: Pt[] = [];
  // A few downloads at a time.
  const bufs = new Map<string, Uint8Array>();
  for (let i = 0; i < nodes.length; i += 6) {
    const batch = nodes.slice(i, i + 6);
    const got = await Promise.all(batch.map((n) => getBytes(`${base}ept-data/${n}.laz`)));
    batch.forEach((n, j) => bufs.set(n, got[j]));
  }
  for (const n of nodes) {
    const buf = bufs.get(n)!;
    const fp = L._malloc(buf.length);
    L.HEAPU8.set(buf, fp);
    const lz = new L.LASZip();
    try {
      lz.open(fp, buf.length);
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const sx = dv.getFloat64(131, true), sy = dv.getFloat64(139, true), sz = dv.getFloat64(147, true);
      const ox = dv.getFloat64(155, true), oy = dv.getFloat64(163, true), oz = dv.getFloat64(171, true);
      const fmt = lz.getPointFormat();
      const len = lz.getPointLength();
      const count = lz.getCount();
      const pp = L._malloc(len);
      for (let i = 0; i < count; i++) {
        lz.getPoint(pp);
        const p = new DataView(L.HEAPU8.buffer, pp, len);
        const x = p.getInt32(0, true) * sx + ox;
        const y = p.getInt32(4, true) * sy + oy;
        if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
        const z = p.getInt32(8, true) * sz + oz;
        const rb = p.getUint8(14);
        let cls: number, nret: number, gps = NaN;
        if (fmt >= 6) {
          nret = rb >> 4;
          cls = p.getUint8(16);
          gps = p.getFloat64(22, true);
        } else {
          nret = (rb >> 3) & 7;
          cls = p.getUint8(15) & 31;
          if (fmt === 1 || fmt === 3) gps = p.getFloat64(20, true);
        }
        pts.push({ x, y, z, cls, nret, gps });
      }
      L._free(pp);
    } finally {
      lz.delete();
      L._free(fp);
    }
  }
  return pts;
}

/** Build the grid (see LidarPayload) from raw points. Exported for tests. */
export function gridFromPoints(pts: Pt[], lat: number, lon: number, radiusM: number, source: string): LidarGrid {
  const cols = Math.ceil((2 * radiusM) / CELL_M);
  const rows = cols;
  const n = cols * rows;
  const kx = DEG * EARTH_R * Math.cos(lat * DEG);
  const ky = DEG * EARTH_R;
  const cellOf = (p: Pt) => {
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

const inflight = new Map<string, Promise<LidarPayload>>();

/** Height grid for a radius around lat/lon from the newest covering 3DEP dataset (cached in DATA_DIR). */
export async function getLidar(lat: number, lon: number, radiusM: number, dataset?: string): Promise<LidarPayload> {
  const r = Math.round(Math.max(30, Math.min(200, radiusM)));
  const sets = await lidarDatasets(lat, lon);
  if (!sets.length) throw Object.assign(new Error('No USGS LiDAR scan covers this location'), { status: 404 });
  const ds = sets.find((s) => s.name === dataset) ?? sets[0];
  const key = `lidar-v3-${ds.name}-${lat.toFixed(5)}_${lon.toFixed(5)}_${r}.json`;
  const cached = await readJson<LidarPayload | null>(key, null);
  if (cached) return cached;
  if (!inflight.has(key)) {
    const p = (async () => {
      const base = ds.url.replace(/ept\.json$/, '');
      const { mx, my } = toMercator(lat, lon);
      const k = 1 / Math.cos(lat * DEG); // Mercator metres per ground metre
      const pts = await readEpt(base, [mx - r * k, my - r * k, mx + r * k, my + r * k]);
      const payload = encodeLidar(gridFromPoints(pts, lat, lon, r, ds.name));
      await writeJson(key, payload);
      return payload;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return inflight.get(key)!;
}
