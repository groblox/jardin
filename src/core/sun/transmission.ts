// How much of the direct sun reaches a point. Everything that shows shade (sun maps, live shadows, the
// horizon chart, the ground in 3D) asks this one question. Every obstacle is treated in 3D: buildings are
// vertical prisms, fences are thin walls, and tree crowns are ellipsoids that let a fraction of light
// through, more when leafless.
import { pointInPolygon } from '../shared/polygon.ts';
import type { SunSample } from './samples.ts';
import type { Obstacle, Site } from '../model/types.ts';
import { addDays, monthDay } from '../shared/util.ts';
import { CROWN_K_LEAF_OFF, CROWN_K_LEAF_ON, heightfieldTransmission, hfSolidAt, type Heightfield } from '../site/lidar.ts';

export interface CompiledObstacle {
  o: Obstacle;
  /** Transmittance when the ray hits this obstacle (0 = opaque). */
  tau: number;
  /** Bounding box in feet, for quick rejection in point-inside tests. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Kept for "can't plant here" but casts no shade (the LiDAR scan already contains it). */
  noShade?: boolean;
}

/** Compiled obstacles plus, when the site uses a LiDAR scan, the height field and crown attenuation. */
export type Compiled = CompiledObstacle[] & { hf?: Heightfield; k?: number };

/** A site together with its laser scan, projected onto the map. A plain site has none and uses the traced shapes. */
export type ShadeSite = Site & { scan?: Heightfield | null };

const EVERGREEN_TAU = 0.1;

const LEAF_ON_TAU = 0.2;

const LEAF_OFF_TAU = 0.65;

/** Whether deciduous trees carry leaves on `date` (frost-date based; handles southern hemisphere). */
export function leafOn(site: Site, date: Date): boolean {
  const y = date.getFullYear();
  for (const yy of [y - 1, y]) {
    const start = addDays(monthDay(yy, site.lastFrost), -14);
    let end = addDays(monthDay(yy, site.firstFrost), 21);
    if (end <= start) end = addDays(monthDay(yy + 1, site.firstFrost), 21);
    if (date >= start && date <= end) return true;
  }
  return false;
}

export function compileObstacles(site: ShadeSite, date: Date): Compiled {
  const leaves = leafOn(site, date);
  const hf = site.shadeSource === 'lidar' && site.lidar ? site.scan : null;
  // With a scan, trees and buildings come from the scan; traced fences still cast shade.
  const list: Compiled = site.obstacles.filter((o) => !hf || o.kind !== 'tree').map((o) => {
    let tau = 0;
    let bb: [number, number, number, number];
    if (o.kind === 'building') {
      const xs = o.points.map((p) => p[0]);
      const ys = o.points.map((p) => p[1]);
      bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    } else if (o.kind === 'tree') {
      tau = o.deciduous ? (leaves ? LEAF_ON_TAU : LEAF_OFF_TAU) : EVERGREEN_TAU;
      bb = [o.x - o.canopyRadiusFt, o.y - o.canopyRadiusFt, o.x + o.canopyRadiusFt, o.y + o.canopyRadiusFt];
    } else {
      tau = o.transmittance;
      bb = [Math.min(o.x1, o.x2), Math.min(o.y1, o.y2), Math.max(o.x1, o.x2), Math.max(o.y1, o.y2)];
    }
    return { o, tau, minX: bb[0], minY: bb[1], maxX: bb[2], maxY: bb[3], noShade: !!hf && o.kind === 'building' };
  });
  if (hf) {
    list.hf = hf;
    list.k = leaves ? CROWN_K_LEAF_ON : CROWN_K_LEAF_OFF;
  }
  return list;
}

/** Distance along ray (px,py)+t(dx,dy) to segment a-b, or -1. */
function raySegment(px: number, py: number, dx: number, dy: number, ax: number, ay: number, bx: number, by: number): number {
  const ex = bx - ax;
  const ey = by - ay;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-12) return -1;
  const wx = ax - px;
  const wy = ay - py;
  const t = (wx * ey - wy * ex) / den;
  const u = (wx * dy - wy * dx) / den;
  return t > 1e-9 && u >= 0 && u <= 1 ? t : -1;
}

/** True if (x,y) sits on an obstacle footprint where nothing can be planted. */
export function isBlockedGround(x: number, y: number, obs: Compiled): boolean {
  if (obs.hf && hfSolidAt(obs.hf, x, y)) return true;
  for (const c of obs) {
    if (c.o.kind === 'building' && x >= c.minX && x <= c.maxX && y >= c.minY && y <= c.maxY && pointInPolygon(x, y, c.o.points)) return true;
    if (c.o.kind === 'tree' && Math.hypot(x - c.o.x, y - c.o.y) < Math.max(1, c.o.canopyRadiusFt * 0.15)) return true;
  }
  return false;
}

/** Fraction of the direct beam reaching (px,py) at height z0 (feet). */
export function transmission(px: number, py: number, z0: number, s: SunSample, obs: Compiled): number {
  if (s.el <= 0) return 0;
  let trans = 1;
  for (const c of obs) {
    if (c.noShade) continue;
    const o = c.o;
    if (o.kind === 'building') {
      if (o.heightFt <= z0) continue;
      const pts = o.points;
      let dmin = Infinity;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const d = raySegment(px, py, s.dx, s.dy, pts[j][0], pts[j][1], pts[i][0], pts[i][1]);
        if (d > 0 && d < dmin) dmin = d;
      }
      if (dmin < Infinity) {
        // A ray that starts inside the footprint is "under the roof".
        if (px >= c.minX && px <= c.maxX && py >= c.minY && py <= c.maxY && pointInPolygon(px, py, pts)) return 0;
        if (z0 + dmin * s.tanEl < o.heightFt) return 0;
      }
    } else if (o.kind === 'fence') {
      if (o.heightFt <= z0) continue;
      const d = raySegment(px, py, s.dx, s.dy, o.x1, o.y1, o.x2, o.y2);
      if (d > 0 && z0 + d * s.tanEl < o.heightFt) {
        trans *= c.tau;
        if (trans === 0) return 0;
      }
    } else {
      const r = o.canopyRadiusFt;
      const a = Math.max(0.5, (o.heightFt - o.trunkHeightFt) / 2);
      const zc = o.trunkHeightFt + a;
      if (zc + a <= z0) continue;
      const ox = (px - o.x) / r;
      const oy = (py - o.y) / r;
      const oz = (z0 - zc) / a;
      const vx = (s.dx * s.cosEl) / r;
      const vy = (s.dy * s.cosEl) / r;
      const vz = s.sinEl / a;
      const A = vx * vx + vy * vy + vz * vz;
      const B = 2 * (ox * vx + oy * vy + oz * vz);
      const C = ox * ox + oy * oy + oz * oz - 1;
      const disc = B * B - 4 * A * C;
      if (disc < 0) continue;
      const far = (-B + Math.sqrt(disc)) / (2 * A);
      if (far > 0) {
        trans *= c.tau;
        if (trans < 1e-4) return 0;
      }
    }
  }
  if (obs.hf) trans *= heightfieldTransmission(obs.hf, px, py, z0, s, obs.k ?? CROWN_K_LEAF_ON);
  return trans;
}
