// Reading points from an Entwine Point Tiles dataset in the public AWS bucket: only the octree nodes over
// the yard are fetched, and decoded with laz-perf.
import { createLazPerf } from 'laz-perf';
import { badGateway } from '../../http/errors.ts';

async function getJson(fetchFn: typeof fetch, url: string) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw badGateway(`${url.split('/').slice(-2).join('/')}: HTTP ${res.status}`);
  return res.json() as Promise<any>;
}

async function getBytes(fetchFn: typeof fetch, url: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw badGateway(`HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      if (attempt >= 2) throw e;
    }
  }
}

let lazP: ReturnType<typeof createLazPerf> | null = null;

export interface LidarPoint { x: number; y: number; z: number; cls: number; nret: number; gps: number }

/** Read every point inside a Mercator box from an EPT dataset. */
export async function readPoints(fetchFn: typeof fetch, base: string, box: [number, number, number, number]): Promise<LidarPoint[]> {
  const ept = await getJson(fetchFn, base + 'ept.json');
  if (String(ept.srs?.horizontal) !== '3857') throw badGateway(`Unsupported LiDAR projection (EPSG:${ept.srs?.horizontal})`);
  const [bx0, by0, , bx1] = ept.bounds as number[];
  const hier: Record<string, number> = {};
  const loaded = new Set<string>();
  const loadHier = async (key: string) => {
    if (loaded.has(key)) return;
    loaded.add(key);
    Object.assign(hier, await getJson(fetchFn, `${base}ept-hierarchy/${key}.json`));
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
  if (nodes.length > 400) throw badGateway('Too much LiDAR data for this area; try a smaller radius');

  lazP ??= createLazPerf();
  const L = await lazP;
  const pts: LidarPoint[] = [];
  // A few downloads at a time.
  const bufs = new Map<string, Uint8Array>();
  for (let i = 0; i < nodes.length; i += 6) {
    const batch = nodes.slice(i, i + 6);
    const got = await Promise.all(batch.map((n) => getBytes(fetchFn, `${base}ept-data/${n}.laz`)));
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
