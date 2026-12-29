// The map: moving, turning and adding things, the 3D scene, and what a survey brings in.
import { expect } from 'vitest';
import type { Garden, Obstacle, Site } from '../../../src/core/model/types.ts';
import { PLANT_BY_ID } from '../../../src/core/crops/plants.ts';
import { plantingsOutside } from '../../../src/core/planning/bed.ts';
import { cameraPose, lotCorners, project, type CameraView } from '../../../src/core/scene/camera.ts';
import { buildScene, sceneHeight } from '../../../src/core/scene/scene.ts';
import { bedBounds, bedToMap } from '../../../src/core/site/bedgeo.ts';
import { addObstacle, changeBed, moveThing, newTree, removeThing, siteThings, turnBed, type Thing } from '../../../src/core/site/edit.ts';
import { toHeightfield, type LidarGrid } from '../../../src/core/site/lidar.ts';
import { buildDraft, extractCrowns, osmBuildingHeight } from '../../../src/core/site/survey.ts';
import { compileObstacles, transmission } from '../../../src/core/sun/transmission.ts';
import { sunSample } from '../../../src/core/sun/samples.ts';
import { bed, gardenWith, planting, sample, today, TODAY } from '../../support/gardens.ts';
import type { Steps, World } from '../steps.ts';

const trees = (g: Garden) => g.site.obstacles.filter((o) => o.kind === 'tree');
const thing = (g: Garden, name: string): Thing => siteThings(g).find((t) => t.name === name)!;
/** Where a thing is: every coordinate it has. */
function place(g: Garden, t: Thing): number[] {
  const b = g.beds.find((x) => x.id === t.id);
  if (b) return [b.x, b.y];
  const o = g.site.obstacles.find((x) => x.id === t.id)!;
  return o.kind === 'tree' ? [o.x, o.y] : o.kind === 'fence' ? [o.x1, o.y1, o.x2, o.y2] : o.points.flat();
}
const NOON = new Date('2027-06-21T17:02:00Z');
const NOW = new Date(`${TODAY}T17:00:00Z`);
const ASPECT = 16 / 9;

function lookFrom(w: World, view: CameraView) {
  const scene = buildScene(w.garden, NOW);
  w.pose = cameraPose(w.garden.site, sceneHeight(scene), view, ASPECT, NOON);
  w.height = sceneHeight(scene);
}

export const siteSteps = (steps: Steps) => steps
  .on('I move the {word} {string} by {number} feet right and {number} feet down', (w, _kind, name, dx, dy) => {
    w.before = w.garden;
    w.garden = moveThing(w.garden, thing(w.garden, name), dx, dy);
  })
  .on('the {word} {string} has moved by {number} feet right and {number} feet down', (w, _kind, name, dx, dy) => {
    const t = thing(w.garden, name);
    w.moved = t.id;
    place(w.garden, t).forEach((v, i) => expect(v).toBeCloseTo(place(w.before, t)[i] + (i % 2 ? dy : dx), 6));
  })
  .on('nothing else has moved', ({ garden, before, moved }) => {
    const rest = siteThings(before).filter((t) => t.id !== moved);
    expect(rest.length).toBeGreaterThan(4);
    for (const t of rest) expect(place(garden, t)).toEqual(place(before, t));
  })

  .on('I shrink {string} to {number} by {number} feet', (w, name, widthFt, lengthFt) => {
    w.before = w.garden;
    w.garden = changeBed(w.garden, thing(w.garden, name).id, (b) => ({ ...b, widthFt, lengthFt }));
  })
  .on('Jardin says which plantings no longer fit', (w) => {
    w.outside = plantingsOutside(w.garden.beds[0]).map((p) => p.id);
    expect(w.outside).toContain('p9'); // the eggplant in the seventh row
    expect(w.outside).not.toContain('p1');
  })
  .on('the plantings that still fit stay in their squares', ({ garden, before }) => expect(garden.beds[0].plantings).toEqual(before.beds[0].plantings))
  .on('a {number} by {number} foot bed with a tomato in its first square', (w, wide, long) => void (w.garden = gardenWith(bed(wide, long, [planting('tomato')]))))
  .on('I turn the bed by {number} degrees', (w, deg) => void (w.garden = turnBed(w.garden, w.garden.beds[0].id, deg)))
  .on('the bed covers {number} by {number} feet of the map', ({ garden }, wide, deep) => {
    const { x0, x1, y0, y1 } = bedBounds(garden.beds[0]);
    expect([x1 - x0, y1 - y0].map((v) => +v.toFixed(6))).toEqual([wide, deep]);
  })
  .on('the tomato is still in its first square', ({ garden }) => expect(garden.beds[0].plantings[0]).toMatchObject({ plantId: 'tomato', col: 0, row: 0 }))

  .on('I add a tree {number} feet tall at {number},{number}', (w, tall, x, y) => {
    w.before = w.garden;
    w.garden = addObstacle(w.garden, newTree(x, y, tall));
  })
  .on('the site has one more tree', ({ garden, before }) => {
    expect(trees(garden)).toHaveLength(trees(before).length + 1);
    expect(trees(garden).at(-1)).toMatchObject({ x: 40, y: 50, heightFt: 30 });
  })
  .on('I remove the tree {string}', (w, name) => {
    w.before = w.garden;
    w.garden = removeThing(w.garden, thing(w.garden, name));
  })
  .on('the tree {string} is gone and nothing else has changed', ({ garden, before }, name) => {
    expect(garden.site.obstacles).toEqual(before.site.obstacles.filter((o: Obstacle) => o.name !== name));
    expect(garden.site.obstacles).toHaveLength(before.site.obstacles.length - 1);
    expect(garden.beds).toBe(before.beds);
  })

  .on('the 3D scene is built', (w) => void (w.scene = buildScene(w.garden, NOW)))
  .on('every bed, tree, building and fence has a solid of the same size and height', ({ garden, scene }) => {
    const solids = [...scene.trees, ...scene.buildings, ...scene.fences];
    expect(solids).toHaveLength(garden.site.obstacles.length);
    for (const o of garden.site.obstacles) expect(solids.find((s) => s.id === o.id)).toMatchObject(o);
    for (const b of garden.beds) expect(scene.beds.find((s: { id: string }) => s.id === b.id)).toMatchObject({ widthFt: b.widthFt, lengthFt: b.lengthFt, heightFt: b.heightFt });
  })
  .on('every crop in the ground stands in its own square', ({ garden, scene }) => {
    expect(scene.crops.length).toBeGreaterThan(5);
    for (const crop of scene.crops) {
      const b = garden.beds.find((x: { id: string }) => x.id === crop.bedId);
      const pl = b.plantings.find((p: { id: string }) => p.id === crop.plantingId);
      const half = PLANT_BY_ID[pl.plantId].span / 2;
      const [x, y] = bedToMap(b, pl.col + half, pl.row + half);
      expect([crop.x, crop.y]).toEqual([x, y]);
    }
  })
  .on('I choose the view {string}', (w, view: CameraView) => lookFrom(w, view))
  .on('the camera stands to the {word} and looks at the middle of the lot', ({ pose }, side) => {
    const [x, y, z] = pose.position;
    // Which way the camera is from the middle: x is east and z is south on a map with north at the top.
    const at = { top: y > 3 * Math.hypot(x, z), north: z < -Math.abs(x), south: z > Math.abs(x), east: x > Math.abs(z), west: x < -Math.abs(z) }[side as 'top'];
    expect(at).toBe(true);
    expect([pose.target[0], pose.target[2]]).toEqual([0, 0]);
  })
  .on('the whole lot is in the picture, with everything on it', ({ garden, pose }) => {
    for (const corner of lotCorners(garden.site.widthFt, garden.site.depthFt, sceneHeight(buildScene(garden, today())))) {
      const at = project(pose, ASPECT, corner)!;
      expect(Math.max(...at.map(Math.abs))).toBeLessThanOrEqual(1);
    }
  })
  .on('I look from the sun at noon in June', (w) => lookFrom(w, 'sun'))
  .on('no shadow is visible from the camera', ({ garden, pose }) => {
    // From the sun, the way to the camera and the way to the sun are the same: whatever is lit is seen, and nothing else.
    const sun = sunSample(NOON.getTime(), garden.site, 0);
    const back = [0, 1, 2].map((i) => pose.position[i] - pose.target[i]);
    const far = Math.hypot(...back);
    [sun.dx * sun.cosEl, sun.sinEl, sun.dy * sun.cosEl].forEach((v, i) => expect(back[i] / far).toBeCloseTo(v, 3));
  })

  // Surveys
  .on('a height map with two separate crowns of {number} and {number} metres', (w, a, b) => {
    const [cols, rows] = [40, 30];
    const heights = new Float32Array(cols * rows);
    const dome = (cx: number, cy: number, top: number) => {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy);
        if (d < 4) heights[r * cols + c] = Math.max(heights[r * cols + c], top * (1 - (d / 4) ** 2 / 3));
      }
    };
    dome(10, 10, b);
    dome(30, 18, a);
    Object.assign(w, { heights, cols, rows });
  })
  .on('the crowns are extracted', (w) => void (w.crowns = extractCrowns(w.heights, w.cols, w.rows, 1)))
  .on('there are two trees at the right places, the taller one first', ({ crowns }) => {
    expect(crowns).toHaveLength(2);
    expect([crowns[0].col, crowns[0].row, crowns[1].col, crowns[1].row].map(Math.round)).toEqual([30, 18, 10, 10]);
    expect(crowns[0].heightM).toBeGreaterThan(crowns[1].heightM);
  })
  .on('a building tagged with {string}', (w, tag: string) => {
    const [key, value] = tag.split('=');
    w.height = osmBuildingHeight({ building: 'yes', [key]: value });
  })
  .on('its height is {number} feet and it is marked as {text}', ({ height }, feet, certainty) => expect(height).toMatchObject({ heightFt: feet, known: certainty === 'known' }))
  .on('the survey finds a tree where I already drew the oak', (w) => {
    w.garden = sample();
    const oak = trees(w.garden).find((o) => o.id === 'oak') as Extract<Obstacle, { kind: 'tree' }>;
    w.draft = buildDraft(w.garden.site, [{ ...oak, id: 'found', name: 'Tree', x: oak.x + 2, source: 'canopy-map' }, newTree(50, 50)], 20);
  })
  .on('the survey marks it as already there', ({ draft }) => {
    expect(draft[0]).toMatchObject({ duplicateOf: 'Oak', selected: false });
    expect(draft[1]).toMatchObject({ duplicateOf: undefined, selected: true });
  })
  .on('a laser scan of a flat yard with one solid block {number} feet high', (w, feet) => {
    const g = gardenWith();
    const cellM = 0.5;
    const n = 160;
    const field = (fill: (east: number, north: number) => number) => Float32Array.from({ length: n * n }, (_, i) => fill(((i % n) + 0.5) * cellM - 40, 40 - (Math.floor(i / n) + 0.5) * cellM));
    const block = (e: number, nn: number) => (Math.abs(e) < 3.048 && Math.abs(nn) < 3.048 ? feet * 0.3048 : 0); // 20 ft square in the middle
    const grid: LidarGrid = {
      source: 'test', acquired: null, lat: g.site.lat, lon: g.site.lon, radiusM: 40, cellM, cols: n, rows: n, density: 8, points: n * n,
      ground: new Float32Array(n * n), top: field(block), base: new Float32Array(n * n), solid: Uint8Array.from(field(block), (v) => (v > 0 ? 1 : 0)),
    };
    const site: Site = { ...g.site, shadeSource: 'lidar', lidar: { source: 'test', acquired: null, lat: g.site.lat, lon: g.site.lon, radiusM: 40, density: 8, fetchedAt: '' } };
    w.scan = { ...site, scan: toHeightfield(site, grid) };
    w.drawn = { ...g.site, obstacles: [{ id: 'b', kind: 'building', name: 'Block', heightFt: feet, points: [[30, 40], [50, 40], [50, 60], [30, 60]] }] };
  })
  .on('the scan and a drawn building of the same size cast the same shade', ({ scan, drawn }) => {
    let same = 0;
    let shaded = 0;
    let all = 0;
    for (const hour of [14, 17, 20]) {
      const at = new Date(`2027-06-21T${hour}:00:00Z`);
      const [a, b] = [compileObstacles(scan, at), compileObstacles(drawn, at)];
      const sun = sunSample(at.getTime(), drawn, 0);
      for (let x = 1; x < 80; x += 2) for (let y = 1; y < 100; y += 2) {
        if (x > 27 && x < 53 && y > 37 && y < 63) continue; // on or right against the block
        const [ta, tb] = [transmission(x, y, 1, sun, a), transmission(x, y, 1, sun, b)];
        all++;
        if (tb < 0.5) shaded++;
        if (Math.abs(ta - tb) < 0.5) same++;
      }
    }
    expect(shaded).toBeGreaterThan(20);
    expect(same / all).toBeGreaterThan(0.97);
  });
