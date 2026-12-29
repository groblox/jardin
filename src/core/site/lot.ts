// The property outline. A lot is either the plain widthFt × depthFt rectangle or a traced
// polygon (site.boundary). With a polygon, widthFt/depthFt are its bounding box, which is also
// the area the sun analysis covers, so the map frame is re-based to keep the polygon at ≥ (0, 0).
import type { Garden, Obstacle, Pt, Site } from '../model/types.ts';
import { pointInPolygon } from '../shared/polygon.ts';
import { siteAnchor } from './geo.ts';

export function lotPolygon(site: Site): Pt[] {
  if (site.boundary && site.boundary.length >= 3) return site.boundary;
  return [[0, 0], [site.widthFt, 0], [site.widthFt, site.depthFt], [0, site.depthFt]];
}

export function inLot(site: Site, x: number, y: number): boolean {
  if (site.boundary && site.boundary.length >= 3) return pointInPolygon(x, y, site.boundary);
  return x >= 0 && y >= 0 && x <= site.widthFt && y <= site.depthFt;
}

/** Area (sq ft) of a simple polygon. */
export function polygonArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(a) / 2;
}

export function moveObstacle(o: Obstacle, dx: number, dy: number): Obstacle {
  if (o.kind === 'building') return { ...o, points: o.points.map(([x, y]) => [x + dx, y + dy] as Pt) };
  if (o.kind === 'tree') return { ...o, x: o.x + dx, y: o.y + dy };
  return { ...o, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy };
}

/** Shift the whole map frame (everything keeps its place on the ground and the photo). */
export function translateGarden(g: Garden, dx: number, dy: number): Garden {
  if (!dx && !dy) return g;
  const s = g.site;
  const a = siteAnchor(s);
  return {
    ...g,
    site: {
      ...s,
      geo: { ...a, x: a.x + dx, y: a.y + dy },
      obstacles: s.obstacles.map((o) => moveObstacle(o, dx, dy)),
      boundary: s.boundary?.map(([x, y]) => [x + dx, y + dy] as Pt),
      underlay: s.underlay && { ...s.underlay, x: s.underlay.x + dx, y: s.underlay.y + dy },
      skyPhotos: s.skyPhotos?.map((p) => (p.x != null && p.y != null ? { ...p, x: p.x + dx, y: p.y + dy } : p)),
    },
    beds: g.beds.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy })),
  };
}

/**
 * Make `pts` the lot outline. The frame shifts by whole feet so the outline starts at (0, 0)
 * (beds stay on the 1 ft grid) and widthFt/depthFt become its bounding box.
 */
export function setBoundary(g: Garden, pts: Pt[]): Garden {
  if (pts.length < 3) return g;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const dx = -Math.floor(Math.min(...xs));
  const dy = -Math.floor(Math.min(...ys));
  // Pin the photo placement before widthFt/depthFt change (the default anchor is the map centre).
  const pinned: Garden = { ...g, site: { ...g.site, geo: siteAnchor(g.site) } };
  const moved = translateGarden(pinned, dx, dy);
  const boundary = pts.map(([x, y]) => [Math.round((x + dx) * 10) / 10, Math.round((y + dy) * 10) / 10] as Pt);
  return {
    ...moved,
    site: {
      ...moved.site,
      boundary,
      widthFt: Math.max(10, Math.ceil(Math.max(...boundary.map((p) => p[0])))),
      depthFt: Math.max(10, Math.ceil(Math.max(...boundary.map((p) => p[1])))),
    },
  };
}

/** Back to a plain rectangle (the traced outline's bounding box). */
export function clearBoundary(g: Garden): Garden {
  return { ...g, site: { ...g.site, geo: siteAnchor(g.site), boundary: undefined } };
}
