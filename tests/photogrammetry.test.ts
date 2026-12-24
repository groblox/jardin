import { describe, expect, it } from 'vitest';
import { heightAt, heightFromShadow, homography, applyH, mapToPhoto, photoToGround, solveCamera, type GroundPair, type Vec2 } from '../src/core/site/photogrammetry.ts';

/**
 * A synthetic camera looking at the yard: positioned at (camX, camY) map feet, camH ft up,
 * looking toward (tx, ty) on the ground. Returns a projector map(x, y, z) → photo pixel.
 */
function makeCamera(opts: { camX: number; camY: number; camH: number; tx: number; ty: number; f: number; W: number; H: number; roll?: number }) {
  const C = [opts.camX, -opts.camY, opts.camH];
  const T = [opts.tx, -opts.ty, 0];
  const fwd = norm(sub(T, C));
  const upW = [0, 0, 1];
  let right = norm(cross(fwd, upW));
  let down = cross(fwd, right);
  if (opts.roll) {
    const c = Math.cos(opts.roll);
    const s = Math.sin(opts.roll);
    [right, down] = [add(scale(right, c), scale(down, s)), add(scale(right, -s), scale(down, c))];
  }
  return (x: number, y: number, z: number): Vec2 => {
    const p = sub([x, -y, z], C);
    const xc = dot(p, right);
    const yc = dot(p, down);
    const zc = dot(p, fwd);
    return [opts.W / 2 + (opts.f * xc) / zc, opts.H / 2 + (opts.f * yc) / zc];
  };
}
const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]);
const scale = (a: number[], k: number) => a.map((v) => v * k);
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
const norm = (a: number[]) => scale(a, 1 / Math.sqrt(dot(a, a)));
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const GROUND: Vec2[] = [[10, 20], [50, 18], [52, 70], [8, 75], [30, 45], [70, 95]];

describe('homography', () => {
  it('recovers an exact projective map', () => {
    const H = [1.2, 0.1, 5, -0.2, 0.9, 3, 0.001, 0.002, 1];
    const src: Vec2[] = [[0, 0], [10, 0], [10, 10], [0, 10], [5, 3]];
    const dst = src.map(([x, y]) => applyH(H, x, y));
    const est = homography(src, dst);
    for (const [x, y] of [[3, 7], [8, 2]] as Vec2[]) {
      const [a, b] = applyH(est, x, y);
      const [c, d] = applyH(H, x, y);
      expect(a).toBeCloseTo(c, 6);
      expect(b).toBeCloseTo(d, 6);
    }
  });
});

describe('camera from a ground homography', () => {
  for (const [label, cam] of [
    ['55° oblique from the south-west', { camX: -120, camY: 260, camH: 260, tx: 40, ty: 50, f: 1800, W: 1920, H: 1080 }],
    ['35° low oblique from the east, rolled', { camX: 400, camY: 60, camH: 200, tx: 40, ty: 55, f: 1400, W: 1600, H: 1200, roll: 0.05 }],
    ['65° steep oblique', { camX: 40, camY: 220, camH: 380, tx: 40, ty: 50, f: 2400, W: 2400, H: 1600 }],
  ] as const) {
    it(`measures a 42 ft tree exactly — ${label}`, () => {
      const proj = makeCamera(cam);
      const pairs: GroundPair[] = GROUND.map((m) => ({ map: m, px: proj(m[0], m[1], 0) }));
      const c = solveCamera(pairs, cam.W, cam.H);
      if (!c.ok) throw new Error(c.reason);
      expect(c.focalPx / cam.f).toBeCloseTo(1, 3);
      expect(c.position.heightFt).toBeCloseTo(cam.camH, 1);
      expect(c.position.x).toBeCloseTo(cam.camX, 1);
      expect(c.position.y).toBeCloseTo(cam.camY, 1);
      expect(c.rmsPx).toBeLessThan(1e-4);
      const base: Vec2 = [35, 60];
      expect(heightAt(c, base, proj(35, 60, 42))).toBeCloseTo(42, 3);
      // Round trips
      const [gx, gy] = photoToGround(c, proj(22, 33, 0));
      expect(gx).toBeCloseTo(22, 4);
      expect(gy).toBeCloseTo(33, 4);
      const [u, v] = mapToPhoto(c, 35, 60, 42);
      const [eu, ev] = proj(35, 60, 42);
      expect(u).toBeCloseTo(eu, 3);
      expect(v).toBeCloseTo(ev, 3);
    });
  }

  it('reports the look-down angle', () => {
    const cam = { camX: 40, camY: 50 + 200, camH: 200, tx: 40, ty: 50, f: 1500, W: 1600, H: 1000 }; // 45°
    const proj = makeCamera(cam);
    const c = solveCamera(GROUND.map((m) => ({ map: m, px: proj(m[0], m[1], 0) })), cam.W, cam.H);
    if (!c.ok) throw new Error(c.reason);
    expect(c.lookDownDeg).toBeCloseTo(45, 1);
  });

  it('stays within ~5% with 1.5 px click noise', () => {
    const cam = { camX: -100, camY: 240, camH: 230, tx: 40, ty: 50, f: 1800, W: 1920, H: 1080 };
    const proj = makeCamera(cam);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 3;
    const errs: number[] = [];
    for (let trial = 0; trial < 20; trial++) {
      const pairs = GROUND.map((m) => {
        const [u, v] = proj(m[0], m[1], 0);
        return { map: m, px: [u + rnd(), v + rnd()] as Vec2 };
      });
      const c = solveCamera(pairs, cam.W, cam.H);
      if (!c.ok) throw new Error(c.reason);
      const [tu, tv] = proj(35, 60, 50);
      errs.push(Math.abs(heightAt(c, [35, 60], [tu + rnd(), tv + rnd()]) - 50) / 50);
    }
    errs.sort((a, b) => a - b);
    expect(errs[Math.floor(errs.length / 2)]).toBeLessThan(0.05);
  });

  it('refuses a straight-down photo and collinear picks', () => {
    const top = makeCamera({ camX: 40, camY: 50.001, camH: 600, tx: 40, ty: 50, f: 2000, W: 1600, H: 1600 });
    const c1 = solveCamera(GROUND.map((m) => ({ map: m, px: top(m[0], m[1], 0) })), 1600, 1600);
    expect(c1.ok).toBe(false);
    const obl = makeCamera({ camX: -120, camY: 260, camH: 260, tx: 40, ty: 50, f: 1800, W: 1920, H: 1080 });
    const line: Vec2[] = [[0, 0], [10, 10], [20, 20], [30, 30.1]];
    const c2 = solveCamera(line.map((m) => ({ map: m, px: obl(m[0], m[1], 0) })), 1920, 1080);
    expect(c2.ok).toBe(false);
    expect(solveCamera([], 100, 100).ok).toBe(false);
  });
});

describe('shadow ratio', () => {
  it('scales by shadow length', () => {
    expect(heightFromShadow(6, 9, 45)).toBe(30);
  });
});
