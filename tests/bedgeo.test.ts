// Turned beds (2026-11-08): a bed's turn on the map moves its squares for sun sampling, hit-testing,
// sky photos and bed placement, and changes which way shadows fall across its grid.
import { describe, it, expect } from 'vitest';
import { bedBounds, bedCorners, bedSquareCentres, bedToMap, dirOnBed, edgeAngles, inBed, mapToBed, normAngle, snapBedAngle } from '../src/core/site/bedgeo.ts';
import { bedWarnings } from '../src/core/planning/bed.ts';
import { findBestPlacements } from '../src/core/sun/placement.ts';
import { photoInBed } from '../src/core/sun/skyphoto.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import type { SunMap } from '../src/core/sun/sunmap.ts';
import type { SkyPhoto } from '../src/core/model/types.ts';

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe('bed geometry', () => {
  const bed = { x: 10, y: 20, widthFt: 4, lengthFt: 8 };

  it('an unturned bed is its plain rectangle', () => {
    close(bedToMap(bed, 0, 0), [10, 20]);
    close(bedToMap(bed, 4, 8), [14, 28]);
    expect(bedBounds(bed)).toEqual({ x0: 10, y0: 20, x1: 14, y1: 28 });
    expect(inBed(bed, 12, 27)).toBe(true);
    expect(inBed(bed, 15, 27)).toBe(false);
    expect(bedSquareCentres(bed)).toHaveLength(32);
    close(bedSquareCentres(bed)[0], [10.5, 20.5]);
  });

  it('turns clockwise about its centre, and back', () => {
    const t = { ...bed, rotDeg: 90 };
    // A 4×8 bed turned 90° lies 8 wide and 4 deep about the same centre (12, 24).
    const bb = bedBounds(t);
    close([bb.x0, bb.y0, bb.x1, bb.y1], [8, 22, 16, 26]);
    // Square A1's corner swings from the top-left to the top-right.
    close(bedToMap(t, 0, 0), [16, 22]);
    close(bedCorners(t)[0], [16, 22]);
    for (const [u, v] of [[0.5, 0.5], [3.2, 7.1], [-1, 9]]) close(mapToBed(t, ...bedToMap(t, u, v)), [u, v]);
    expect(inBed(t, 9, 24)).toBe(true); // was outside before turning
    expect(inBed(t, 12, 21)).toBe(false); // was inside
  });

  it('shadows fall across a turned grid the other way', () => {
    close(dirOnBed({ ...bed, rotDeg: 180 }, [0, -1]), [0, 1]);
    // Turned 90° clockwise the grid's top faces east, so map north is the grid's left.
    close(dirOnBed({ ...bed, rotDeg: 90 }, [0, -1]), [-1, 0]);
  });

  it('folds angles and snaps to nearby directions', () => {
    expect(normAngle(270)).toBe(-90);
    expect(normAngle(-180)).toBe(180);
    expect(normAngle(540)).toBe(180);
    expect(normAngle(38.3)).toBe(38.3);
    expect(snapBedAngle(38.3, [])).toBe(38.3);
    expect(edgeAngles([[0, 0], [10, 0], [10, 10]], false)).toEqual([90, 180]);
    expect(snapBedAngle(2, [])).toBe(0);
    expect(snapBedAngle(88.5, [])).toBe(90);
    expect(snapBedAngle(44, [])).toBe(45);
    expect(snapBedAngle(20, [])).toBe(20);
    // A lot line at 12° lines a bed up at 12, 102, -78…
    expect(snapBedAngle(100, [12])).toBe(102);
    expect(snapBedAngle(-80, [12])).toBe(-78);
    expect(snapBedAngle(30, [12])).toBe(30);
  });
});

describe('turned beds elsewhere', () => {
  it('tall crops shade toward the pole in the grid as turned', () => {
    const site = { ...sampleGarden().site, northDeg: 0, lat: 40 };
    const plantings = [
      { id: 'a', plantId: 'tomato', col: 1, row: 2, method: 'transplant' as const, season: 2025 },
      { id: 'c', plantId: 'pepper', col: 1, row: 1, method: 'transplant' as const, season: 2025 },
    ];
    const shades = (rotDeg?: number) => bedWarnings(newBed({ widthFt: 4, lengthFt: 4, rotDeg, plantings }), site).some((x) => x.message.includes('will shade'));
    expect(shades()).toBe(true); // the pepper is north of the tomato
    expect(shades(180)).toBe(false); // turned around, it's south of it
  });

  it('a sky photo counts for a turned bed where the bed now lies', () => {
    const photo = { x: 9, y: 24 } as SkyPhoto;
    const bed = { x: 10, y: 20, widthFt: 4, lengthFt: 8 };
    expect(photoInBed(photo, bed, 0)).toBe(false);
    expect(photoInBed(photo, { ...bed, rotDeg: 90 }, 0)).toBe(true);
  });

  it('new-bed suggestions keep clear of a turned bed but not its whole bounding box', () => {
    const cols = 40;
    const rows = 40;
    const map: SunMap = {
      cols, rows, cellFt: 1, sunHours: new Float32Array(cols * rows).fill(8), dli: new Float32Array(cols * rows).fill(30),
      blocked: new Uint8Array(cols * rows), maxSunHours: 12, openDli: 40, dates: [],
    } as SunMap;
    const existing = newBed({ x: 18, y: 14, widthFt: 4, lengthFt: 12, rotDeg: 45 });
    const picks = findBestPlacements(map, { widthFt: 2, lengthFt: 2, clearanceFt: 1, count: 400, allowRotate: false, existingBeds: [existing] });
    // None overlaps the turned bed…
    for (const p of picks)
      for (const [u, v] of [[0.5, 0.5], [1.5, 0.5], [0.5, 1.5], [1.5, 1.5]]) expect(inBed(existing, p.x + u, p.y + v)).toBe(false);
    // …but some sit inside its bounding box, in the corners the 45° turn leaves open.
    const bb = bedBounds(existing);
    expect(picks.some((p) => p.x >= bb.x0 && p.x + 2 <= bb.x1 && p.y >= bb.y0 && p.y + 2 <= bb.y1)).toBe(true);
  });
});
