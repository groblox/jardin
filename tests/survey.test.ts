import { describe, expect, it } from 'vitest';
import type { Site } from '../src/core/model/types.ts';
import { canopyPxToLatLon, latLonToCanopyPx, latLonToMap, mapToLatLon, surveyArea, tileQuadkey, CANOPY_TILE_PX } from '../src/core/site/geo.ts';
import { buildDraft, canopyToTrees, extractCrowns, osmBuildingHeight, osmToBuildings, parseOsmLengthFt } from '../src/core/site/survey.ts';

const site = (northDeg = 0, extra: Partial<Site> = {}): Site => ({
  name: 't', lat: 40, lon: -75, widthFt: 80, depthFt: 100, northDeg, lastFrost: '04-15', firstFrost: '10-20', obstacles: [], ...extra,
});

/** Paint a cone-shaped crown into a grid. */
function cone(grid: Uint8Array, cols: number, cr: number, cc: number, h: number, rPx: number) {
  const rows = grid.length / cols;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const d = Math.hypot(r - cr, c - cc);
      if (d <= rPx) grid[r * cols + c] = Math.max(grid[r * cols + c], Math.round(h * (1 - 0.6 * (d / rPx))));
    }
}

describe('georeferencing', () => {
  it('round-trips map feet ↔ lat/lon, with map rotation', () => {
    for (const n of [0, 30, -115]) {
      const s = site(n);
      const ll = mapToLatLon(s, 12, 87);
      const [x, y] = latLonToMap(s, ll.lat, ll.lon);
      expect(x).toBeCloseTo(12, 6);
      expect(y).toBeCloseTo(87, 6);
    }
  });

  it('puts north up when northDeg = 0 and east to the right', () => {
    const s = site(0);
    const [x1, y1] = latLonToMap(s, 40 + 100 / 364000, -75); // ~100 ft north
    expect(x1).toBeCloseTo(40, 0);
    expect(y1).toBeCloseTo(50 - 100, -0.5);
    const [x2] = latLonToMap(s, 40, -75 + 0.001);
    expect(x2).toBeGreaterThan(40 + 270); // 0.001° lon ≈ 280 ft at 40°N
    expect(x2).toBeLessThan(40 + 290);
  });

  it('north at map-right (northDeg 90) sends a northern point to +x', () => {
    const [x, y] = latLonToMap(site(90), 40.0001, -75);
    expect(x - 40).toBeGreaterThan(30);
    expect(Math.abs(y - 50)).toBeLessThan(1e-6);
  });

  it('honours an explicit anchor', () => {
    const s = site(0, { geo: { lat: 40.001, lon: -75.001, x: 0, y: 0 } });
    expect(latLonToMap(s, 40.001, -75.001)).toEqual([0, 0]);
  });

  it('survey area covers the property plus margin', () => {
    const a = surveyArea(site(), 100);
    expect(a.radiusM).toBeCloseTo((Math.hypot(80, 100) / 2 + 100) * 0.3048, 6);
  });

  it('canopy global pixels match the published tile for a known spot', () => {
    const p = latLonToCanopyPx(40.0379, -75.341);
    expect(tileQuadkey(Math.floor(p.col / CANOPY_TILE_PX), Math.floor(p.row / CANOPY_TILE_PX))).toBe('032010102');
    const back = canopyPxToLatLon(p.col, p.row);
    expect(back.lat).toBeCloseTo(40.0379, 9);
    expect(back.lon).toBeCloseTo(-75.341, 9);
  });
});

describe('crown extraction', () => {
  it('separates two trees and measures height and spread', () => {
    const cols = 60;
    const g = new Uint8Array(cols * 40);
    cone(g, cols, 20, 15, 20, 7); // 20 m tree, ~7 px crown
    cone(g, cols, 20, 42, 12, 5);
    const crowns = extractCrowns(g, cols, 40, 1);
    expect(crowns).toHaveLength(2);
    const [a, b] = crowns;
    expect(a.heightM).toBe(20);
    expect(a.col).toBeCloseTo(15.5, 0);
    expect(a.row).toBeCloseTo(20.5, 0);
    expect(a.radiusM).toBeGreaterThan(5);
    expect(a.radiusM).toBeLessThan(8);
    expect(b.heightM).toBe(12);
    expect(b.col).toBeCloseTo(42.5, 0);
  });

  it('splits touching crowns along the valley', () => {
    const cols = 40;
    const g = new Uint8Array(cols * 30);
    cone(g, cols, 15, 12, 18, 8);
    cone(g, cols, 15, 26, 16, 8);
    const crowns = extractCrowns(g, cols, 30, 1);
    expect(crowns).toHaveLength(2);
    expect(crowns[0].col).toBeLessThan(19);
    expect(crowns[1].col).toBeGreaterThan(19);
  });

  it('ignores shrubs and noise', () => {
    const cols = 30;
    const g = new Uint8Array(cols * 30);
    cone(g, cols, 10, 10, 2, 3); // 2 m shrub
    g[25 * cols + 25] = 9; // single-pixel spike
    expect(extractCrowns(g, cols, 30, 1)).toHaveLength(0);
  });

  it('places canopy trees on the map in feet, with OSM leaf type', () => {
    const s = site(0);
    const cols = 41;
    const centre = latLonToCanopyPx(40, -75);
    const col0 = Math.floor(centre.col) - 20;
    const row0 = Math.floor(centre.row) - 20;
    const g = new Uint8Array(cols * cols);
    cone(g, cols, 20, 20, 15, 5);
    const anchor = { lat: 40, lon: -75, x: 40, y: 50 };
    const ll = canopyPxToLatLon(col0 + 20.5, row0 + 20.5);
    const trees = canopyToTrees(s, { row0, col0, rows: cols, cols, heights: g }, anchor, [{ lat: ll.lat, lon: ll.lon, tags: { leaf_type: 'needleleaved', species: 'Picea abies' } }]);
    expect(trees).toHaveLength(1);
    const t = trees[0];
    expect(Math.abs(t.x - 40)).toBeLessThan(3);
    expect(Math.abs(t.y - 50)).toBeLessThan(3);
    expect(t.heightFt).toBeCloseTo(15 / 0.3048, 0);
    expect(t.deciduous).toBe(false);
    expect(t.name).toBe('Picea abies');
    expect(t.source).toBe('canopy-map');
  });
});

describe('OSM buildings', () => {
  it('parses length tags', () => {
    expect(parseOsmLengthFt('10')).toBeCloseTo(32.81, 1);
    expect(parseOsmLengthFt('10 m')).toBeCloseTo(32.81, 1);
    expect(parseOsmLengthFt('30 ft')).toBe(30);
    expect(parseOsmLengthFt("12'6\"")).toBe(12.5);
    expect(parseOsmLengthFt('tall')).toBeUndefined();
  });

  it('derives heights from tags, else flags a default', () => {
    expect(osmBuildingHeight({ building: 'house', 'building:levels': '2' })).toMatchObject({ heightFt: 25, known: true });
    expect(osmBuildingHeight({ building: 'garage' })).toMatchObject({ heightFt: 10, known: false });
    expect(osmBuildingHeight({ building: 'yes', height: '9' }).heightFt).toBe(30);
  });

  it('converts footprints and flags duplicates of drawn buildings', () => {
    const s = site(0, { obstacles: [{ id: 'h', kind: 'building', name: 'My house', heightFt: 22, points: [[30, 40], [50, 40], [50, 60], [30, 60]] }] });
    const anchor = { lat: 40, lon: -75, x: 40, y: 50 };
    const ft = (dx: number, dy: number) => mapToLatLon(s, 40 + dx, 50 + dy, anchor);
    const square = (cx: number, cy: number, h: number) => [ft(cx - h, cy - h), ft(cx + h, cy - h), ft(cx + h, cy + h), ft(cx - h, cy + h), ft(cx - h, cy - h)];
    const ways = [
      { id: 1, tags: { building: 'house' }, geometry: square(0, 0, 9) },
      { id: 2, tags: { building: 'garage' }, geometry: square(30, 40, 5) },
      { id: 3, tags: { building: 'house' }, geometry: square(400, 0, 10) }, // far away
    ];
    const blds = osmToBuildings(s, ways, anchor);
    expect(blds).toHaveLength(3);
    expect(blds[0].points).toHaveLength(4);
    expect(blds[0].points[0][0]).toBeCloseTo(31, 0);
    const draft = buildDraft(s, blds, 100);
    expect(draft).toHaveLength(2);
    expect(draft[0]).toMatchObject({ duplicateOf: 'My house', selected: false, onSite: true });
    expect(draft[1]).toMatchObject({ selected: true });
    expect(draft[1].obstacle.review).toMatch(/height unknown/);
  });
});
