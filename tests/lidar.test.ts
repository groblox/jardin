import { describe, expect, it } from 'vitest';
import { gridFromPoints } from '../server/lidar.ts';
import { CROWN_K_LEAF_ON, decodeLidar, encodeLidar, heightfieldTransmission, toHeightfield, type Heightfield } from '../src/core/lidar.ts';
import { compileObstacles, setHeightfield, transmission } from '../src/core/shade.ts';
import { sampleGarden } from '../src/core/defaults.ts';
import { toMercator } from '../src/core/geo.ts';

const LAT = 33.4, LON = -86.8;
const M_PER_DEG_LAT = 111320;
/** A point `e` m east and `n` m north of (LAT, LON), in Web Mercator. */
const pt = (e: number, n: number, z: number, cls: number, nret = 1) => {
  const { mx, my } = toMercator(LAT + n / M_PER_DEG_LAT, LON + e / (M_PER_DEG_LAT * Math.cos((LAT * Math.PI) / 180)));
  return { x: mx, y: my, z, cls, nret, gps: 4.0e8 };
};

function scene() {
  const pts = [];
  for (let e = -19.5; e < 20; e += 0.3) for (let n = -19.5; n < 20; n += 0.3) pts.push(pt(e, n, 100, 2));
  // A 6 m flat roof (single echoes) 5–10 m east, and a 12 m tree (multiple echoes) 5–10 m west.
  for (let e = 5; e < 10; e += 0.3) for (let n = -2.5; n < 2.5; n += 0.3) pts.push(pt(e, n, 106, 1, 1));
  for (let e = -10; e < -5; e += 0.3) for (let n = -2.5; n < 2.5; n += 0.3) {
    pts.push(pt(e, n, 112, 1, 3));
    pts.push(pt(e, n, 106, 1, 3));
    pts.push(pt(e, n, 103, 1, 3));
  }
  return gridFromPoints(pts, LAT, LON, 20, 'TEST');
}

describe('LiDAR height grid', () => {
  const g = scene();
  const at = (e: number, n: number) => Math.floor((20 - n) / g.cellM) * g.cols + Math.floor((e + 20) / g.cellM);

  it('separates ground, roofs and trees', () => {
    expect(g.ground[at(0, 0)]).toBeCloseTo(100, 1);
    expect(g.top[at(7, 0)]).toBeCloseTo(6, 1);
    expect(g.solid[at(7, 0)]).toBe(1);
    expect(g.top[at(-7, 0)]).toBeCloseTo(12, 1);
    expect(g.solid[at(-7, 0)]).toBe(0);
    expect(g.base[at(-7, 0)]).toBeLessThanOrEqual(6);
    expect(g.top[at(0, 0)]).toBe(0);
    expect(g.acquired).toMatch(/^20\d\d-\d\d-\d\d$/);
  });

  it('survives encoding for the browser', () => {
    const back = decodeLidar(JSON.parse(JSON.stringify(encodeLidar(g))));
    expect(back.cols).toBe(g.cols);
    expect(back.ground[at(0, 0)]).toBeCloseTo(g.ground[at(0, 0)], 1);
    expect(back.top[at(-7, 0)]).toBeCloseTo(g.top[at(-7, 0)], 1);
    expect(back.solid[at(7, 0)]).toBe(1);
  });
});

describe('LiDAR shading', () => {
  // Flat ground, a 20 ft wall of solid cells from x = 10..12, and a 30 ft crown from x = -12..-2 (base 10 ft).
  const cols = 60, rows = 20, cell = 1;
  const hf: Heightfield = { x0: -30, y0: -10, cell, cols, rows, ground: new Float32Array(cols * rows), top: new Float32Array(cols * rows), base: new Float32Array(cols * rows), solid: new Uint8Array(cols * rows), maxAbs: 30 };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = hf.x0 + c + 0.5, i = r * cols + c;
    if (x > 10 && x < 12) { hf.top[i] = 20; hf.solid[i] = 1; }
    if (x > -12 && x < -2) { hf.top[i] = 30; hf.base[i] = 10; }
  }
  const sun = (dx: number, el: number) => ({ el, dx, dy: 0, tanEl: Math.tan((el * Math.PI) / 180), cosEl: Math.cos((el * Math.PI) / 180) });

  it('roofs and walls block, open sky is clear', () => {
    expect(heightfieldTransmission(hf, 0, 0, 1, sun(1, 30), CROWN_K_LEAF_ON)).toBe(0); // wall 10 ft east, sun low in the east
    expect(heightfieldTransmission(hf, 0, 0, 1, sun(1, 80), CROWN_K_LEAF_ON)).toBe(1); // high sun clears it
  });

  it('foliage dims light by how far the ray travels through it', () => {
    const t60 = heightfieldTransmission(hf, 0, 0, 1, sun(-1, 60), CROWN_K_LEAF_ON);
    expect(t60).toBeGreaterThan(0.2);
    expect(t60).toBeLessThan(0.5);
    // A wider crown (x = -22..-2) lets less through at the same sun angle.
    const wide: Heightfield = { ...hf, top: hf.top.slice(), base: hf.base.slice() };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = hf.x0 + c + 0.5;
      if (x > -22 && x < -2) { wide.top[r * cols + c] = 30; wide.base[r * cols + c] = 10; }
    }
    expect(heightfieldTransmission(wide, 0, 0, 1, sun(-1, 60), CROWN_K_LEAF_ON)).toBeLessThan(t60);
    // A lower sun slips partly under the 10 ft crown base, so more gets through than at 60°.
    expect(heightfieldTransmission(hf, 0, 0, 1, sun(-1, 45), CROWN_K_LEAF_ON)).toBeGreaterThan(t60);
  });

  it('replaces traced trees and building shade when the scan is on', () => {
    const g = sampleGarden();
    const site = { ...g.site, shadeSource: 'lidar' as const, lidar: { source: 'TEST', acquired: null, lat: LAT, lon: LON, radiusM: 20, density: 10, fetchedAt: '' } };
    setHeightfield(hf);
    const obs = compileObstacles(site, new Date(2026, 6, 1));
    expect(obs.hf).toBe(hf);
    expect(obs.some((c) => c.o.kind === 'tree')).toBe(false);
    expect(obs.filter((c) => c.o.kind === 'building').every((c) => c.noShade)).toBe(true);
    const traced = compileObstacles({ ...site, shadeSource: 'traced' }, new Date(2026, 6, 1));
    expect(traced.hf).toBeUndefined();
    expect(traced.some((c) => c.o.kind === 'tree')).toBe(true);
    // transmission() folds the height field in.
    expect(transmission(0, 0, 1, { ...sun(1, 30), t: 0, az: 90, sinEl: 0.5, dtH: 0, dni: 0, dhi: 0 }, obs)).toBe(0);
    setHeightfield(null);
  });

  it('projects a scan onto a rotated map', () => {
    const site = { ...sampleGarden().site, northDeg: 30, lat: LAT, lon: LON, geo: undefined };
    const proj = toHeightfield(site, scene());
    expect(proj.cols).toBe(Math.ceil((2 * 20 * 3.28084) / 2));
    expect(Math.max(...proj.top)).toBeCloseTo(12 * 3.28084, 0);
    expect(proj.maxAbs).toBeCloseTo((100 + 12) * 3.28084, 0);
  });
});
