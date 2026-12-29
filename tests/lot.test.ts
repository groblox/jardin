import { describe, expect, it } from 'vitest';
import type { Garden, Pt } from '../src/core/model/types.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { clearBoundary, inLot, lotPolygon, polygonArea, setBoundary } from '../src/core/site/lot.ts';
import { mapToLatLon } from '../src/core/site/geo.ts';
import { findBestPlacements } from '../src/core/sun/placement.ts';
import { buildDraft } from '../src/core/site/survey.ts';
import type { SunMap } from '../src/core/sun/sunmap.ts';

describe('lot outline', () => {
  it('defaults to the width × depth rectangle', () => {
    const site = sampleGarden().site;
    expect(lotPolygon(site)).toEqual([[0, 0], [80, 0], [80, 100], [0, 100]]);
    expect(inLot(site, 40, 50)).toBe(true);
    expect(inLot(site, -1, 50)).toBe(false);
  });

  it('measures polygon area either winding', () => {
    const sq: Pt[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(polygonArea(sq)).toBe(100);
    expect(polygonArea([...sq].reverse())).toBe(100);
    expect(polygonArea([[0, 0], [10, 0], [0, 10]])).toBe(50);
  });

  it('re-bases the frame so a traced lot starts at (0,0) without moving anything on the ground', () => {
    const g0 = sampleGarden();
    // An L-shaped lot partly at negative coordinates.
    const pts: Pt[] = [[-20.4, -10], [60, -10], [60, 40], [20, 40], [20, 90], [-20.4, 90]];
    const before = { house: g0.site.obstacles[0], bed: g0.beds[0] };
    const houseLL = mapToLatLon(g0.site, before.house.kind === 'building' ? before.house.points[0][0] : 0, before.house.kind === 'building' ? before.house.points[0][1] : 0);
    const g = setBoundary(g0, pts);
    // Shift is by whole feet: −floor(−20.4) = 21, −floor(−10) = 10.
    expect(g.site.boundary![0]).toEqual([0.6, 0]);
    expect(g.site.widthFt).toBe(81);
    expect(g.site.depthFt).toBe(100);
    expect(g.beds[0].x).toBe(before.bed.x + 21);
    expect(g.beds[0].y).toBe(before.bed.y + 10);
    // Same lat/lon for the same ground point.
    const h = g.site.obstacles[0];
    const after = mapToLatLon(g.site, h.kind === 'building' ? h.points[0][0] : 0, h.kind === 'building' ? h.points[0][1] : 0);
    expect(after.lat).toBeCloseTo(houseLL.lat, 9);
    expect(after.lon).toBeCloseTo(houseLL.lon, 9);
    // The notch of the L is outside the lot.
    expect(inLot(g.site, 21 + 40, 10 + 60)).toBe(false);
    expect(inLot(g.site, 21 + 0, 10 + 60)).toBe(true);
  });

  it('going back to a rectangle keeps the photo placement', () => {
    const g = setBoundary(sampleGarden(), [[0, 0], [50, 0], [50, 50]]);
    const r = clearBoundary(g);
    expect(r.site.boundary).toBeUndefined();
    expect(r.site.geo).toEqual(g.site.geo);
  });

  it('keeps suggested beds inside a traced lot', () => {
    const cols = 20;
    const rows = 20;
    const n = cols * rows;
    const map = { cols, rows, cellFt: 1, sunHours: new Float32Array(n).fill(10), dli: new Float32Array(n).fill(30), blocked: new Uint8Array(n) } as unknown as SunMap;
    // Triangle lot: only the lower-left half of the square is in.
    const boundary: Pt[] = [[0, 0], [0, 20], [20, 20]];
    const cs = findBestPlacements(map, { widthFt: 4, lengthFt: 4, count: 10, boundary });
    expect(cs.length).toBeGreaterThan(0);
    for (const c of cs) for (const [x, y] of [[c.x + 0.5, c.y + 0.5], [c.x + 3.5, c.y + 3.5], [c.x + 0.5, c.y + 3.5], [c.x + 3.5, c.y + 0.5]]) expect(y).toBeGreaterThanOrEqual(x);
  });

  it('marks imports on/off the traced lot', () => {
    const g: Garden = setBoundary(sampleGarden(), [[0, 0], [40, 0], [40, 40], [0, 40]]);
    const site = { ...g.site, obstacles: [] };
    const tree = (id: string, x: number, y: number) => ({ id, kind: 'tree' as const, name: id, x, y, canopyRadiusFt: 5, heightFt: 30, trunkHeightFt: 5, deciduous: true });
    const d = buildDraft(site, [tree('in', 20, 20), tree('out', 60, 60)], 100);
    expect(d.find((i) => i.obstacle.id === 'in')?.onSite).toBe(true);
    expect(d.find((i) => i.obstacle.id === 'out')?.onSite).toBe(false);
  });
});
