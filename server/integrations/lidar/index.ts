// The height grid around a point, from the newest survey that covers it.
import { encodeLidar, type LidarPayload } from '../../../src/core/site/lidar.ts';
import { toMercator } from '../../../src/core/site/geo.ts';
import { DEG } from '../../../src/core/shared/util.ts';
import { notFound } from '../../http/errors.ts';
import type { JsonFiles } from '../../storage/files.ts';
import { createLidarCatalogue } from './catalogue.ts';
import { gridFromPoints } from './grid.ts';
import { readPoints } from './points.ts';

export function createLidar({ indexUrl, files, fetchFn }: { indexUrl: string; files: JsonFiles; fetchFn: typeof fetch }) {
  const datasets = createLidarCatalogue({ indexUrl, files, fetchFn });
  const inflight = new Map<string, Promise<LidarPayload>>();

  /** Height grid for a radius around lat/lon from the newest covering 3DEP dataset (cached in DATA_DIR). */
  async function getLidar(lat: number, lon: number, radiusM: number, dataset?: string): Promise<LidarPayload> {
    const r = Math.round(Math.max(30, Math.min(200, radiusM)));
    const sets = await datasets(lat, lon);
    if (!sets.length) throw notFound('No USGS LiDAR scan covers this location');
    const ds = sets.find((s) => s.name === dataset) ?? sets[0];
    const key = `lidar-v3-${ds.name}-${lat.toFixed(5)}_${lon.toFixed(5)}_${r}.json`;
    const cached = await files.read<LidarPayload | null>(key, null);
    if (cached) return cached;
    if (!inflight.has(key)) {
      const p = (async () => {
        const base = ds.url.replace(/ept\.json$/, '');
        const { mx, my } = toMercator(lat, lon);
        const k = 1 / Math.cos(lat * DEG); // Mercator metres per ground metre
        const pts = await readPoints(fetchFn, base, [mx - r * k, my - r * k, mx + r * k, my + r * k]);
        const payload = encodeLidar(gridFromPoints(pts, lat, lon, r, ds.name));
        await files.write(key, payload);
        return payload;
      })().finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return inflight.get(key)!;
  }

  return { datasets, around: getLidar };
}
