// Aerial-photo basemap: which Web-Mercator tiles cover a part of the (feet-based, possibly
// rotated) map, and the affine transform that places each tile on it.
import type { Site } from '../model/types.ts';
import { EARTH_R, FT_PER_M, fromMercator, latLonToMap, mapToLatLon, siteAnchor, toMercator } from './geo.ts';
import { DEG } from '../shared/util.ts';

export const TILE_PX = 256;
export const MAX_IMAGERY_ZOOM = 19;
export const IMAGERY_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const IMAGERY_ATTRIBUTION = 'Powered by Esri · Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community';

export interface PlacedTile {
  z: number;
  x: number;
  y: number;
  url: string;
  /** Canvas transform (a, b, c, d, e, f) mapping tile pixels → map feet. */
  m: [number, number, number, number, number, number];
}

const WORLD_M = 2 * Math.PI * EARTH_R;

/** Ground feet per tile pixel at zoom z. */
export function tileFtPerPx(lat: number, z: number): number {
  return ((WORLD_M * Math.cos(lat * DEG)) / (TILE_PX * 2 ** z)) * FT_PER_M;
}

/** Highest-useful zoom for a view showing `pxPerFt` device pixels per foot. */
export function chooseZoom(lat: number, pxPerFt: number): number {
  const z0 = Math.log2((WORLD_M * Math.cos(lat * DEG) * FT_PER_M * pxPerFt) / TILE_PX);
  return Math.max(3, Math.min(MAX_IMAGERY_ZOOM, Math.ceil(z0 - 0.3)));
}

/** Tiles covering the map rectangle [x0,x1]×[y0,y1] (feet), placed on the map. */
export function tilesForView(site: Site, x0: number, y0: number, x1: number, y1: number, z: number, urlTemplate = IMAGERY_URL): PlacedTile[] {
  const anchor = siteAnchor(site);
  const corners = [mapToLatLon(site, x0, y0, anchor), mapToLatLon(site, x1, y0, anchor), mapToLatLon(site, x0, y1, anchor), mapToLatLon(site, x1, y1, anchor)];
  const n = 2 ** z;
  const tileM = WORLD_M / n;
  const toTile = (lat: number, lon: number) => {
    const { mx, my } = toMercator(lat, lon);
    return { tx: (mx + WORLD_M / 2) / tileM, ty: (WORLD_M / 2 - my) / tileM };
  };
  const ts = corners.map((c) => toTile(c.lat, c.lon));
  const tx0 = Math.floor(Math.min(...ts.map((t) => t.tx)));
  const tx1 = Math.floor(Math.max(...ts.map((t) => t.tx)));
  const ty0 = Math.max(0, Math.floor(Math.min(...ts.map((t) => t.ty))));
  const ty1 = Math.min(n - 1, Math.floor(Math.max(...ts.map((t) => t.ty))));
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 400) return []; // zoomed far out: not worth it
  const corner = (tx: number, ty: number) => {
    const ll = fromMercator(tx * tileM - WORLD_M / 2, WORLD_M / 2 - ty * tileM);
    return latLonToMap(site, ll.lat, ll.lon, anchor);
  };
  const out: PlacedTile[] = [];
  for (let ty = ty0; ty <= ty1; ty++)
    for (let tx = tx0; tx <= tx1; tx++) {
      const x = ((tx % n) + n) % n;
      const p0 = corner(tx, ty);
      const p1 = corner(tx + 1, ty);
      const p2 = corner(tx, ty + 1);
      out.push({
        z,
        x,
        y: ty,
        url: urlTemplate.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(ty)),
        m: [(p1[0] - p0[0]) / TILE_PX, (p1[1] - p0[1]) / TILE_PX, (p2[0] - p0[0]) / TILE_PX, (p2[1] - p0[1]) / TILE_PX, p0[0], p0[1]],
      });
    }
  return out;
}

/**
 * Marching squares: line segments (map feet) where a cell grid crosses `level`.
 * Values are at cell centres; squares touching a `blocked` cell (trunk, building) are skipped.
 */
export function contourSegments(values: ArrayLike<number>, cols: number, rows: number, cellFt: number, level: number, blocked?: ArrayLike<number>): [number, number, number, number][] {
  const v = (c: number, r: number) => values[r * cols + c];
  const isBlocked = (c: number, r: number) => !!blocked?.[r * cols + c];
  const segs: [number, number, number, number][] = [];
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cols - 1; c++) {
      if (isBlocked(c, r) || isBlocked(c + 1, r) || isBlocked(c, r + 1) || isBlocked(c + 1, r + 1)) continue;
      const a = v(c, r), b = v(c + 1, r), d = v(c, r + 1), e = v(c + 1, r + 1);
      // Corner positions (cell centres) in feet.
      const X0 = (c + 0.5) * cellFt, X1 = X0 + cellFt, Y0 = (r + 0.5) * cellFt, Y1 = Y0 + cellFt;
      const lerp = (p: number, q: number) => (level - p) / (q - p || 1e-9);
      const pts: [number, number][] = [];
      if ((a >= level) !== (b >= level)) pts.push([X0 + lerp(a, b) * cellFt, Y0]);
      if ((b >= level) !== (e >= level)) pts.push([X1, Y0 + lerp(b, e) * cellFt]);
      if ((d >= level) !== (e >= level)) pts.push([X0 + lerp(d, e) * cellFt, Y1]);
      if ((a >= level) !== (d >= level)) pts.push([X0, Y0 + lerp(a, d) * cellFt]);
      if (pts.length === 2) segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1]]);
      else if (pts.length === 4) {
        segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1]]);
        segs.push([pts[2][0], pts[2][1], pts[3][0], pts[3][1]]);
      }
    }
  return segs;
}
