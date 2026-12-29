// Which USGS 3DEP airborne LiDAR surveys cover a point.
import { badGateway } from '../../http/errors.ts';
import type { JsonFiles } from '../../storage/files.ts';

interface IndexEntry {
  name: string;
  url: string;
  count: number;
  bbox: [number, number, number, number];
  polys: number[][][][];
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

export function createLidarCatalogue({ indexUrl, files, fetchFn }: { indexUrl: string; files: JsonFiles; fetchFn: typeof fetch }) {
  let indexP: Promise<IndexEntry[]> | null = null;

  async function loadIndex(): Promise<IndexEntry[]> {
    const cached = await files.read<{ at: string; entries: IndexEntry[] } | null>('lidar-index.json', null);
    if (cached && Date.now() - Date.parse(cached.at) < 30 * 86400000) return cached.entries;
    const res = await fetchFn(indexUrl, { signal: AbortSignal.timeout(60000) }).catch(() => {
      throw badGateway('The USGS LiDAR catalogue is unreachable right now. Try again in a minute.');
    });
    if (!res.ok) throw badGateway(`USGS LiDAR catalogue: HTTP ${res.status}`);
    const fc = (await res.json()) as { features: { properties: { name: string; url: string; count: number }; geometry: { type: string; coordinates: any } }[] };
    const entries = fc.features.map((f) => {
      const polys: number[][][][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of polys) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      return { name: f.properties.name, url: f.properties.url, count: f.properties.count, bbox: [x0, y0, x1, y1] as IndexEntry['bbox'], polys };
    });
    await files.write('lidar-index.json', { at: new Date().toISOString(), entries });
    return entries;
  }

  /** Datasets covering the point, newest first. */
  async function lidarDatasets(lat: number, lon: number) {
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

  return lidarDatasets;
}
