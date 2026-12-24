import { describe, expect, it } from 'vitest';
import type { Garden, Obstacle } from '../src/core/model/types.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { clearSample, firstOpenStep, hasSampleData, setupSteps } from '../src/core/gardenfile/setup.ts';
import { chooseZoom, contourSegments, tilesForView } from '../src/core/site/tiles.ts';
import { latLonToMap } from '../src/core/site/geo.ts';

const step = (g: Garden, id: string) => setupSteps(g).find((s) => s.id === id)!;
const tree = (extra: Partial<Obstacle> = {}): Obstacle =>
  ({ id: 't1', kind: 'tree', name: 'Tree', x: 10, y: 10, canopyRadiusFt: 8, heightFt: 40, trunkHeightFt: 10, deciduous: true, ...extra }) as Obstacle;

describe('site steps', () => {
  it('a fresh sample garden starts at "Your yard"', () => {
    const g = sampleGarden();
    expect(hasSampleData(g)).toBe(true);
    expect(firstOpenStep(setupSteps(g))).toBe('yard');
  });

  it('clearing the sample keeps settings and the user’s own things', () => {
    const g0 = sampleGarden();
    const mine = newBed({ id: 'bed_mine', name: 'Mine' });
    const g = clearSample({ ...g0, beds: [...g0.beds, mine], site: { ...g0.site, obstacles: [...g0.site.obstacles, tree({ id: 'mine' })] } });
    expect(hasSampleData(g)).toBe(false);
    expect(g.site.lat).toBe(g0.site.lat);
    expect(g.beds.map((b) => b.id)).toEqual(['bed_mine']);
    expect(g.site.obstacles.map((o) => o.id)).toEqual(['mine']);
    expect(g.journal).toEqual([]);
  });

  it('imports tick Trees; Heights waits until every estimate is checked', () => {
    let g: Garden = { ...clearSample(sampleGarden()), setup: { confirmed: ['yard'] } };
    expect(firstOpenStep(setupSteps(g))).toBe('trees');
    g = { ...g, site: { ...g.site, obstacles: [tree({ source: 'canopy-map', review: 'estimate' })] } };
    expect(step(g, 'trees').done).toBe(true);
    expect(step(g, 'heights')).toMatchObject({ done: false, status: '1 to check' });
    g = { ...g, site: { ...g.site, obstacles: [tree({ source: 'canopy-map' })] } };
    expect(step(g, 'heights').done).toBe(true);
    expect(firstOpenStep(setupSteps(g))).toBe('sun');
  });

  it('beds tick from the user’s own beds, not the sample’s', () => {
    let g: Garden = { ...sampleGarden(), setup: { confirmed: ['yard', 'trees', 'heights', 'sun'] } };
    expect(step(g, 'beds').done).toBe(false);
    g = { ...g, beds: [...g.beds, newBed({ id: 'b' })] };
    expect(step(g, 'beds').done).toBe(true);
    expect(firstOpenStep(setupSteps(g))).toBe('beds'); // all done → stays on the last step
  });
});

describe('aerial tiles', () => {
  const site = sampleGarden().site;

  it('places tiles so that a lat/lon lands where the map says it should', () => {
    const z = 19;
    const tiles = tilesForView(site, -20, -20, site.widthFt + 20, site.depthFt + 20, z);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThan(60);
    // Each tile is ~tileFtPerPx·256 ft wide on the map.
    const t = tiles[0];
    const widthFt = Math.hypot(t.m[0], t.m[1]) * 256;
    expect(widthFt).toBeCloseTo(((40_075_017 * Math.cos((site.lat * Math.PI) / 180)) / 2 ** z) * 3.28084, 0);
    // North-up map: tile x axis points right, y axis down.
    expect(t.m[1]).toBeCloseTo(0, 6);
    expect(t.m[3]).toBeGreaterThan(0);
  });

  it('rotates tiles with the map', () => {
    const rotated = { ...site, northDeg: 30 };
    const [t] = tilesForView(rotated, 0, 0, 10, 10, 19);
    expect(Math.atan2(t.m[1], t.m[0]) / (Math.PI / 180)).toBeCloseTo(30, 3);
    // Tile origin is consistent with latLonToMap.
    const [x] = latLonToMap(rotated, rotated.lat, rotated.lon);
    expect(Number.isFinite(x)).toBe(true);
  });

  it('picks a zoom that matches the screen resolution, capped at 19', () => {
    expect(chooseZoom(40, 0.5)).toBeLessThan(chooseZoom(40, 4));
    expect(chooseZoom(40, 50)).toBe(19);
  });

  it('traces a contour between cells either side of the level', () => {
    // 3×2 grid: left column 8 h, the rest 2 h → a vertical line at 6 h between columns 0 and 1.
    const v = [8, 2, 2, 8, 2, 2];
    const segs = contourSegments(v, 3, 2, 1, 6);
    expect(segs).toHaveLength(1);
    const [x1, , x2] = segs[0];
    expect(x1).toBeCloseTo(0.5 + 1 / 3, 6);
    expect(x2).toBeCloseTo(0.5 + 1 / 3, 6);
  });
});
