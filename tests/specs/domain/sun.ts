// Where the sun is, what throws shade, and how much sun the yard gets.
import { expect } from 'vitest';
import type { Obstacle, Pt, Site } from '../../../src/core/model/types.ts';
import { findBestPlacements } from '../../../src/core/sun/placement.ts';
import { growingSeasonDates, sunSample, type SunSample } from '../../../src/core/sun/samples.ts';
import { photoSun, pixelToAzEl, type SkyMask } from '../../../src/core/sun/skyphoto.ts';
import { sunPosition, sunTimes } from '../../../src/core/sun/solar.ts';
import { computeSunMap, sunInputsKey, type SunMap } from '../../../src/core/sun/sunmap.ts';
import { compileObstacles, transmission } from '../../../src/core/sun/transmission.ts';
import { gardenWith, YEAR } from '../../support/gardens.ts';
import type { Steps, World } from '../steps.ts';

/** A yard of 100 by 100 feet with north at the top. */
const yard = (...obstacles: Obstacle[]): Site => ({ ...gardenWith().site, widthFt: 100, depthFt: 100, northDeg: 0, obstacles });
const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const MIDDLE = box(40, 40, 60, 60);

/** A sun at this height and bearing, on this map. */
function sunAt(site: Site, el: number, az: number): SunSample {
  const real = sunSample(Date.parse('2027-06-21T17:00:00Z'), site, 0);
  const turned = ((az + site.northDeg) * Math.PI) / 180;
  const rad = (el * Math.PI) / 180;
  return { ...real, az, el, sinEl: Math.sin(rad), tanEl: Math.tan(rad), cosEl: Math.cos(rad), dx: Math.sin(turned), dy: -Math.cos(turned) };
}
/** The share of the sunlight that gets to the ground here. */
const light = (w: World, x: number, y: number, date = new Date(YEAR, 5, 21, 12)) => transmission(x, y, 0, w.sun, compileObstacles(w.site, date));
const at = (map: SunMap, x: number, y: number) => map.sunHours[Math.floor(y / map.cellFt) * map.cols + Math.floor(x / map.cellFt)];

/** How much of the light gets through a tree whose crown is between the sun and the ground, in this month. */
function through(w: World, id: string, month: number): number {
  const tree = w.site.obstacles.find((o: Obstacle) => o.id === id);
  // The sun stands 45 degrees high in the south, so the middle of the crown shades the spot as far north as it is high.
  return light({ ...w, sun: sunAt(w.site, 45, 180) }, tree.x, tree.y - tree.heightFt * 0.6, new Date(YEAR, month, 15, 12));
}

export const sunSteps = (steps: Steps) => steps
  .on('a yard at latitude {number} and longitude {number}', (w, lat, lon) => void Object.assign(w, { lat, lon }))
  .on('I look at the sun on {word} {word} UTC', (w, date, time) => void (w.sun = sunPosition(new Date(`${date}T${time}:00Z`), w.lat, w.lon)))
  .on('the sun stands {number} degrees high, give or take {number}', ({ sun }, el, slack) => expect(Math.abs(sun.elevation - el)).toBeLessThanOrEqual(slack))
  .on('it bears {number} degrees, give or take {number}', ({ sun }, az, slack) => expect(Math.abs(((sun.azimuth - az + 540) % 360) - 180)).toBeLessThanOrEqual(slack))
  .on('{word} 21 has between {number} and {number} hours of daylight', ({ lat, lon }, month, least, most) => {
    const { sunrise, sunset } = sunTimes(YEAR, month === 'June' ? 5 : 11, 21, lat, lon);
    const hours = (sunset!.getTime() - sunrise!.getTime()) / 3600000;
    expect(hours).toBeGreaterThan(least);
    expect(hours).toBeLessThan(most);
  })

  .on('an open yard with a {number} foot building in the middle', (w, heightFt) => void (w.site = yard({ id: 'b', kind: 'building', name: 'Barn', heightFt, points: MIDDLE })))
  .on('north points to the right of the map', (w) => void (w.site = { ...w.site, northDeg: 90 }))
  .on('the sun stands {number} degrees high in the south', (w, el) => void (w.sun = sunAt(w.site, el, 180)))
  .on('a spot {number} feet north of the building is in {word}', (w, feet, what) => expect(light(w, 50, 40 - feet) < 0.5 ? 'shade' : 'sun').toBe(what))
  .on('a spot {number} feet south of the building is in {word}', (w, feet, what) => expect(light(w, 50, 60 + feet) < 0.5 ? 'shade' : 'sun').toBe(what))
  .on('a spot {number} feet to the right of the building is in {word}', (w, feet, what) => expect(light(w, 60 + feet, 50) < 0.5 ? 'shade' : 'sun').toBe(what))

  .on('a yard with a maple that loses its leaves and a spruce that does not', (w) => {
    const tree = { kind: 'tree', heightFt: 40, canopyRadiusFt: 12, trunkHeightFt: 6 } as const;
    w.site = yard({ ...tree, id: 'maple', name: 'Maple', x: 25, y: 60, deciduous: true }, { ...tree, id: 'spruce', name: 'Spruce', x: 75, y: 60, deciduous: false });
  })
  .on('the maple blocks less light in January than in July', (w) => {
    expect(through(w, 'maple', 6)).toBeLessThan(0.5);
    expect(through(w, 'maple', 0)).toBeGreaterThan(through(w, 'maple', 6) + 0.2);
  })
  .on('the spruce blocks the same light in January as in July', (w) => {
    expect(through(w, 'spruce', 6)).toBeLessThan(0.5);
    expect(through(w, 'spruce', 0)).toBe(through(w, 'spruce', 6));
  })
  .on('a yard with a lattice fence that lets half the light through', (w) => {
    const fence = { kind: 'fence', heightFt: 8, x1: 10, x2: 90 } as const;
    w.site = yard({ ...fence, id: 'lattice', name: 'Lattice', y1: 30, y2: 30, transmittance: 0.5 }, { ...fence, id: 'solid', name: 'Boards', y1: 80, y2: 80, transmittance: 0 });
    w.sun = sunAt(w.site, 45, 180);
  })
  .on('the shade behind the lattice is lighter than behind a solid fence', (w) => {
    expect(light(w, 50, 76)).toBe(0);
    expect(light(w, 50, 26)).toBeCloseTo(0.5, 1);
  })

  .on('the sun map is worked out for the growing season', (w) => {
    w.site ??= w.garden.site;
    const began = performance.now();
    w.map = computeSunMap(w.site, growingSeasonDates(w.site, YEAR), {});
    w.took = performance.now() - began;
  })
  .on('the open corner gets more hours of sun than the spot just north of the building', ({ map }) => expect(at(map, 5, 95)).toBeGreaterThan(at(map, 50, 36) + 1))
  .on('no spot gets more sun than the length of the day', ({ map }) => {
    expect(map.maxSunHours).toBeGreaterThan(9);
    expect(Math.max(...map.sunHours)).toBeLessThanOrEqual(map.maxSunHours + 1e-3);
  })
  .on('I ask for the best places for a {number} by {number} foot bed', (w, widthFt, lengthFt) => void (w.places = findBestPlacements(w.map, { widthFt, lengthFt, allowRotate: true })))
  .on('every suggestion lies inside the lot and clear of the building', ({ places }) => {
    expect(places.length).toBeGreaterThan(0);
    for (const p of places) {
      const [x1, y1] = [p.x + p.widthFt, p.y + p.lengthFt];
      expect(p.x >= 0 && p.y >= 0 && x1 <= 100 && y1 <= 100).toBe(true);
      expect(x1 <= 40 || p.x >= 60 || y1 <= 40 || p.y >= 60).toBe(true);
    }
  })
  .on('the first suggestion is the sunniest', ({ places }) => {
    for (const p of places) expect(places[0].meanSun).toBeGreaterThanOrEqual(p.meanSun - 0.05);
  })

  .on('I rename a bed', (w) => {
    w.key = sunInputsKey(w.garden.site, 0);
    w.garden = { ...w.garden, beds: w.garden.beds.map((b: object, i: number) => (i ? b : { ...b, name: 'Herbs' })) };
  })
  .on('the sun map is still current', ({ garden, key }) => expect(sunInputsKey(garden.site, 0)).toBe(key))
  .on('I make the garage {number} feet taller', (w, feet) => {
    const { site } = w.garden;
    expect(site.obstacles.some((o: Obstacle) => o.id === 'garage')).toBe(true);
    w.garden = { ...w.garden, site: { ...site, obstacles: site.obstacles.map((o: Obstacle) => (o.id === 'garage' ? { ...o, heightFt: o.heightFt + feet } : o)) } };
  })
  .on('the sun map is out of date', ({ garden, key }) => expect(sunInputsKey(garden.site, 0)).not.toBe(key))

  .on('a sky photo whose southern half is blocked up to {number} degrees', (w, upTo) => {
    const [width, height] = [360, 180];
    const sky = (blocked: boolean): SkyMask => ({
      w: width, h: height, threshold: 128, auto: 128,
      sky: Uint8Array.from({ length: width * height }, (_, i) => {
        const [az, el] = pixelToAzEl(i % width, Math.floor(i / width), 0, width, height);
        return el > 0 && !(blocked && az > 90 && az < 270 && el < upTo) ? 1 : 0;
      }),
    });
    const { site } = gardenWith();
    w.photo = photoSun(site, sky(true), 0, YEAR);
    w.open = photoSun(site, sky(false), 0, YEAR);
  })
  .on('the photo gives fewer hours of sun than an open sky', ({ photo, open }) => {
    expect(open.sunHours).toBeCloseTo(open.maxSunHours, 0);
    expect(photo.sunHours).toBeLessThan(open.sunHours - 2);
  });
