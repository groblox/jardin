// Buildings and tagged trees from OpenStreetMap (ODbL), through the Overpass API; addresses through
// Nominatim (at most one request a second, identified, cached).
import type { OsmFetch } from '../../src/core/site/survey.ts';
import type { Config } from '../config.ts';
import { badGateway, messageOf } from '../http/errors.ts';
import type { JsonFiles } from '../storage/files.ts';

// Overpass rejects requests without a descriptive client name (HTTP 406).
export const UA = 'Jardin-garden-planner/0.1 (+https://github.com/groblox/jardin)';

export interface GeocodeHit {
  label: string;
  lat: number;
  lon: number;
}

interface OsmElement {
  type: 'way' | 'node';
  id: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
  lat: number;
  lon: number;
}

export function createOpenStreetMap({ config: { overpassUrls, nominatimUrl }, files, fetchFn }: { config: Config['maps']; files: JsonFiles; fetchFn: typeof fetch }) {
  async function getOsm(lat: number, lon: number, radiusM: number): Promise<OsmFetch> {
    radiusM = Math.min(300, Math.max(10, radiusM));
    const key = `osm-${lat.toFixed(5)}_${lon.toFixed(5)}_${Math.round(radiusM)}.json`;
    const cached = await files.read<OsmFetch | null>(key, null);
    if (cached && Date.now() - Date.parse(cached.fetchedAt) < 30 * 86400_000) return cached;

    const R = Math.round(radiusM);
    const q = `[out:json][timeout:60];(way["building"](around:${R},${lat},${lon});node["natural"="tree"](around:${R},${lat},${lon}););out tags geom;`;
    const errors: string[] = [];
    // The main instance is slow (25–40 s) and intermittently answers 502/504 when overloaded, but a
    // retry a few seconds later usually works; mirrors are often unreachable, so they come last.
    const attempts = [overpassUrls[0], ...overpassUrls];
    for (const [i, endpoint] of attempts.entries()) {
      try {
        if (i === 1) await new Promise((r) => setTimeout(r, 4000));
        const res = await fetchFn(endpoint, {
          method: 'POST',
          headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(q),
          signal: AbortSignal.timeout(i < 2 ? 70000 : 30000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const els = ((await res.json()) as { elements?: OsmElement[] }).elements ?? [];
        const out: OsmFetch = {
          buildings: els.flatMap((e) => (e.type === 'way' && Array.isArray(e.geometry) ? [{ id: e.id, tags: e.tags ?? {}, geometry: e.geometry }] : [])),
          trees: els.filter((e) => e.type === 'node').map((e) => ({ lat: e.lat, lon: e.lon, tags: e.tags ?? {} })),
          endpoint,
          fetchedAt: new Date().toISOString(),
          attribution: '© OpenStreetMap contributors (ODbL)',
        };
        await files.write(key, out);
        return out;
      } catch (e) {
        errors.push(`${new URL(endpoint).host}: ${messageOf(e)}`);
      }
    }
    if (cached) return cached;
    console.warn(`Overpass failed: ${errors.join('; ')}`);
    throw badGateway(`OpenStreetMap is busy or unreachable right now — try again in a minute, or draw buildings yourself. (${[...new Set(errors.map((e) => e.replace(/The operation was aborted due to timeout/, 'timed out')))].join('; ')})`);
  }

  const geocodeCache = new Map<string, GeocodeHit[]>();
  let lastGeocode = 0;

  /** Address → coordinates via OpenStreetMap Nominatim (≤ 1 request/s, identified, cached). */
  async function geocode(q: string): Promise<GeocodeHit[]> {
    const key = q.trim().toLowerCase();
    if (!key) return [];
    const hit = geocodeCache.get(key);
    if (hit) return hit;
    const wait = lastGeocode + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastGeocode = Date.now();
    const url = `${nominatimUrl}/search?format=jsonv2&limit=5&q=${encodeURIComponent(q.trim())}`;
    let res: Response;
    try {
      res = await fetchFn(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    } catch (e) {
      throw badGateway(`Address search is unreachable right now (${(e as Error).message}). You can paste coordinates instead.`);
    }
    if (!res.ok) throw badGateway(`Address search failed (HTTP ${res.status}). You can paste coordinates instead.`);
    const rows = (await res.json()) as { display_name: string; lat: string; lon: string }[];
    const out = rows.map((r) => ({ label: r.display_name, lat: Number(r.lat), lon: Number(r.lon) }));
    geocodeCache.set(key, out);
    return out;
  }

  return { around: getOsm, geocode };
}
