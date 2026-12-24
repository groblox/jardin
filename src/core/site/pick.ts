// What a pointer on the map is over, and what it snaps to. Distances are in map feet: the caller turns its
// finger- or mouse-sized reach into feet at the current zoom.
import type { Garden, Pt, Site } from '../model/types.ts';
import { pointInPolygon } from '../shared/polygon.ts';
import { bedCentre, edgeAngles, inBed } from './bedgeo.ts';
import type { ThingRef } from './edit.ts';
import { lotPolygon } from './lot.ts';

export function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
}

/** The topmost thing at a point: beds, then fences (within `reachFt`), then trees, then buildings. */
export function thingAt(garden: Garden, x: number, y: number, reachFt = 0): ThingRef | null {
  const bed = garden.beds.findLast((b) => inBed(b, x, y));
  if (bed) return { type: 'bed', id: bed.id };
  const { obstacles } = garden.site;
  const hit =
    obstacles.findLast((o) => o.kind === 'fence' && distanceToSegment(x, y, o.x1, o.y1, o.x2, o.y2) < Math.max(1.5, reachFt)) ??
    obstacles.findLast((o) => o.kind === 'tree' && Math.hypot(x - o.x, y - o.y) <= o.canopyRadiusFt) ??
    obstacles.findLast((o) => o.kind === 'building' && pointInPolygon(x, y, o.points));
  return hit ? { type: 'obstacle', id: hit.id } : null;
}

/** The nearest existing corner (lot, buildings, `extra`) within `reachFt`, else the point itself; to a tenth of a foot. */
export function snapToCorner(site: Site, x: number, y: number, reachFt: number, extra: Pt[] = [], skip?: Pt): Pt {
  let best: Pt = [x, y];
  let reach = reachFt;
  for (const c of [...lotPolygon(site), ...site.obstacles.flatMap((o) => (o.kind === 'building' ? o.points : [])), ...extra]) {
    const d = Math.hypot(c[0] - x, c[1] - y);
    if (c === skip || d >= reach) continue;
    reach = d;
    best = c;
  }
  return [Math.round(best[0] * 10) / 10, Math.round(best[1] * 10) / 10];
}

export interface OutlineHandle {
  /** Index of the corner, or of the corner before the midpoint. */
  i: number;
  mid: boolean;
}

/** The corner of an outline within `reachFt` of a point, else the middle of a side (where a corner can be added). */
export function outlineHandleAt(points: Pt[], x: number, y: number, reachFt: number): OutlineHandle | null {
  const nearest = (candidates: Pt[], reach: number) => {
    let best = -1;
    let bd = reach;
    candidates.forEach(([a, b], i) => {
      const d = Math.hypot(a - x, b - y);
      if (d > bd) return;
      bd = d;
      best = i;
    });
    return best;
  };
  const corner = nearest(points, reachFt);
  if (corner >= 0) return { i: corner, mid: false };
  const side = nearest(points.map(([a, b], i) => {
    const [c, d] = points[(i + 1) % points.length];
    return [(a + c) / 2, (b + d) / 2];
  }), reachFt * 0.875);
  return side >= 0 ? { i: side, mid: true } : null;
}

/** Directions a turning bed's sides snap to: the lot lines, walls and fences near it, and other turned beds. */
export function turnReferences(garden: Garden, bedId: string): number[] {
  const bed = garden.beds.find((b) => b.id === bedId);
  if (!bed) return [];
  const [cx, cy] = bedCentre(bed);
  const reach = 40 + Math.hypot(bed.widthFt, bed.lengthFt) / 2;
  return [
    ...edgeAngles(lotPolygon(garden.site)),
    ...garden.site.obstacles.flatMap((o) => {
      if (o.kind === 'building' && o.points.some(([x, y]) => Math.hypot(x - cx, y - cy) < reach)) return edgeAngles(o.points);
      if (o.kind === 'fence' && distanceToSegment(cx, cy, o.x1, o.y1, o.x2, o.y2) < reach) return edgeAngles([[o.x1, o.y1], [o.x2, o.y2]], false);
      return [];
    }),
    ...garden.beds.flatMap((o) => (o.id !== bedId && o.rotDeg ? [o.rotDeg] : [])),
  ];
}
