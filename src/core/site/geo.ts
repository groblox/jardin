// Georeferencing: tie the feet-based map to latitude/longitude, plus Web-Mercator helpers
// for the global canopy-height raster. A local equirectangular projection is accurate to
// well under an inch across a yard, which is far better than any of the source data.
import type { Pt, Site } from '../model/types.ts';
import { DEG } from '../shared/util.ts';

export const EARTH_R = 6378137;
export const FT_PER_M = 1 / 0.3048;

export interface GeoAnchor {
  lat: number;
  lon: number;
  x: number;
  y: number;
}

/** The map point whose lat/lon we know. Defaults to the site location at the map centre. */
export function siteAnchor(site: Site): GeoAnchor {
  return site.geo ?? { lat: site.lat, lon: site.lon, x: site.widthFt / 2, y: site.depthFt / 2 };
}

/** Map feet for a lat/lon, honouring the map's north rotation. */
export function latLonToMap(site: Site, lat: number, lon: number, anchor = siteAnchor(site)): Pt {
  const east = ((lon - anchor.lon) * DEG * EARTH_R * Math.cos(anchor.lat * DEG)) * FT_PER_M;
  const north = (lat - anchor.lat) * DEG * EARTH_R * FT_PER_M;
  const t = site.northDeg * DEG;
  // North on the map points along (sin t, −cos t); east along (cos t, sin t) — y grows downward.
  return [anchor.x + east * Math.cos(t) + north * Math.sin(t), anchor.y + east * Math.sin(t) - north * Math.cos(t)];
}

export function mapToLatLon(site: Site, x: number, y: number, anchor = siteAnchor(site)): { lat: number; lon: number } {
  const t = site.northDeg * DEG;
  const dx = x - anchor.x;
  const dy = y - anchor.y;
  const east = (dx * Math.cos(t) + dy * Math.sin(t)) / FT_PER_M;
  const north = (dx * Math.sin(t) - dy * Math.cos(t)) / FT_PER_M;
  return {
    lat: anchor.lat + north / EARTH_R / DEG,
    lon: anchor.lon + east / (EARTH_R * Math.cos(anchor.lat * DEG)) / DEG,
  };
}

/** Centre of the property and the radius (m) that covers it plus `marginFt`. */
export function surveyArea(site: Site, marginFt: number): { lat: number; lon: number; radiusM: number } {
  const c = mapToLatLon(site, site.widthFt / 2, site.depthFt / 2);
  const halfDiagFt = Math.hypot(site.widthFt, site.depthFt) / 2;
  return { ...c, radiusM: (halfDiagFt + marginFt) / FT_PER_M };
}

// ---------- Web Mercator (EPSG:3857) ----------

export function toMercator(lat: number, lon: number): { mx: number; my: number } {
  return { mx: lon * DEG * EARTH_R, my: EARTH_R * Math.log(Math.tan(Math.PI / 4 + (lat * DEG) / 2)) };
}

export function fromMercator(mx: number, my: number): { lat: number; lon: number } {
  return { lat: (2 * Math.atan(Math.exp(my / EARTH_R)) - Math.PI / 2) / DEG, lon: mx / EARTH_R / DEG };
}

/**
 * The Meta/WRI canopy-height map is one 65 536 px GeoTIFF per zoom-9 quadkey, i.e. a global
 * pixel grid of 2^25 px across the Mercator world. Global pixel (col,row) → tile (col>>16,row>>16).
 */
export const CANOPY_ZOOM = 9;
export const CANOPY_TILE_PX = 65536;
export const CANOPY_WORLD_PX = CANOPY_TILE_PX * 2 ** CANOPY_ZOOM;
export const CANOPY_PX_M = (2 * Math.PI * EARTH_R) / CANOPY_WORLD_PX; // ≈ 1.194 Mercator metres

/** Continuous global pixel coordinates (pixel centres at .5). */
export function latLonToCanopyPx(lat: number, lon: number): { col: number; row: number } {
  const { mx, my } = toMercator(lat, lon);
  return { col: (mx + Math.PI * EARTH_R) / CANOPY_PX_M, row: (Math.PI * EARTH_R - my) / CANOPY_PX_M };
}

export function canopyPxToLatLon(col: number, row: number): { lat: number; lon: number } {
  return fromMercator(col * CANOPY_PX_M - Math.PI * EARTH_R, Math.PI * EARTH_R - row * CANOPY_PX_M);
}

export function tileQuadkey(tx: number, ty: number, z = CANOPY_ZOOM): string {
  let q = '';
  for (let i = z; i > 0; i--) {
    const m = 1 << (i - 1);
    q += String((tx & m ? 1 : 0) + (ty & m ? 2 : 0));
  }
  return q;
}

/** Ground metres per canopy pixel at a latitude (Mercator stretches by 1/cos φ). */
export const canopyGroundM = (lat: number) => CANOPY_PX_M * Math.cos(lat * DEG);
