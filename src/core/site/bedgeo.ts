// Where a bed lies on the map. (x, y) is the bed's top-left corner before it's turned, and rotDeg turns
// it clockwise about its centre (as the photo underlay turns). Bed feet (u, v): u runs across the width
// (the Beds grid's columns), v along the length (its rows), from the top-left corner of the unturned bed.
import type { Pt } from '../model/types.ts';
import { DEG } from '../shared/util.ts';

export type BedShape = { x: number; y: number; widthFt: number; lengthFt: number; rotDeg?: number };

/** An angle in degrees folded into (-180, 180]. */
export function normAngle(deg: number): number {
  // Only shifts when needed, so an angle already in range comes back exactly as given (38.3, not 38.300…01).
  const a = deg % 360;
  return a > 180 ? a - 360 : a <= -180 ? a + 360 : a;
}

export const bedCentre = (b: BedShape): Pt => [b.x + b.widthFt / 2, b.y + b.lengthFt / 2];

/** The map point of a spot given in bed feet. */
export function bedToMap(b: BedShape, u: number, v: number): Pt {
  const [cx, cy] = bedCentre(b);
  const du = u - b.widthFt / 2;
  const dv = v - b.lengthFt / 2;
  const t = (b.rotDeg ?? 0) * DEG;
  if (!t) return [cx + du, cy + dv];
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [cx + du * c - dv * s, cy + du * s + dv * c];
}

/** Bed feet of a map point (may fall outside the bed). */
export function mapToBed(b: BedShape, x: number, y: number): Pt {
  const [cx, cy] = bedCentre(b);
  const dx = x - cx;
  const dy = y - cy;
  const t = (b.rotDeg ?? 0) * DEG;
  if (!t) return [dx + b.widthFt / 2, dy + b.lengthFt / 2];
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [dx * c + dy * s + b.widthFt / 2, -dx * s + dy * c + b.lengthFt / 2];
}

/** Corners on the map, clockwise from the grid's top-left (square A1). */
export const bedCorners = (b: BedShape): Pt[] => [bedToMap(b, 0, 0), bedToMap(b, b.widthFt, 0), bedToMap(b, b.widthFt, b.lengthFt), bedToMap(b, 0, b.lengthFt)];

/** Whether a map point lies in the bed, or within `slackFt` of it. */
export function inBed(b: BedShape, x: number, y: number, slackFt = 0): boolean {
  const [u, v] = mapToBed(b, x, y);
  return u >= -slackFt && v >= -slackFt && u <= b.widthFt + slackFt && v <= b.lengthFt + slackFt;
}

/** The bed's extent on the map (axis-aligned box around its corners). */
export function bedBounds(b: BedShape): { x0: number; y0: number; x1: number; y1: number } {
  const cs = bedCorners(b);
  const xs = cs.map((p) => p[0]);
  const ys = cs.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Map points at the middle of each square foot of the bed (for sampling sun). */
export function bedSquareCentres(b: BedShape): Pt[] {
  const out: Pt[] = [];
  for (let v = 0.5; v < b.lengthFt; v += 1) for (let u = 0.5; u < b.widthFt; u += 1) out.push(bedToMap(b, u, v));
  return out;
}

/** A direction on the map, as it points on the bed's (unturned) grid. */
export function dirOnBed(b: BedShape, [dx, dy]: Pt): Pt {
  const t = (b.rotDeg ?? 0) * DEG;
  if (!t) return [dx, dy];
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [dx * c + dy * s, -dx * s + dy * c];
}

/** Directions (degrees clockwise from map up) of a polygon's or line's edges. */
export function edgeAngles(pts: Pt[], closed = true): number[] {
  const out: number[] = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    if (Math.hypot(x1 - x0, y1 - y0) < 2) continue; // tiny edges are noise
    out.push(Math.atan2(x1 - x0, -(y1 - y0)) / DEG);
  }
  return out;
}

/**
 * Snap a bed's turn so its sides line up with a nearby reference direction (a lot line, wall or fence):
 * a bed's sides are square to each other, so any reference ± 90° lines it up too. Square to the map
 * (0°) and 45° always count. Returns the angle unchanged when nothing is within `tolDeg`.
 */
export function snapBedAngle(deg: number, refs: number[], tolDeg = 3): number {
  let best = deg;
  let bd = tolDeg;
  for (const r of [0, 45, ...refs]) {
    const off = ((((deg - r) % 90) + 135) % 90) - 45; // deg - r folded into [-45, 45)
    if (Math.abs(off) < bd) {
      bd = Math.abs(off);
      best = deg - off;
    }
  }
  return normAngle(Math.round(best * 10) / 10);
}
