// Changes to what stands on the site, used by the map, the 3D view and the number fields alike.
import type { Bed, Garden, Obstacle, Pt } from '../model/types.ts';
import { uid } from '../shared/util.ts';
import { normAngle } from './bedgeo.ts';
import { moveObstacle } from './lot.ts';
import { obstacleCentre } from './survey.ts';

export interface ThingRef {
  type: 'bed' | 'obstacle';
  id: string;
}

export interface Thing extends ThingRef {
  kind: 'bed' | Obstacle['kind'];
  name: string;
  centre: Pt;
  heightFt: number;
}

const bedThing = (b: Bed): Thing => ({ type: 'bed', id: b.id, kind: 'bed', name: b.name, centre: [b.x + b.widthFt / 2, b.y + b.lengthFt / 2], heightFt: b.heightFt });
const obstacleThing = (o: Obstacle): Thing => ({ type: 'obstacle', id: o.id, kind: o.kind, name: o.name, centre: obstacleCentre(o), heightFt: o.heightFt });

/** Everything on the site, beds first. */
export const siteThings = (g: Garden): Thing[] => [...g.beds.map(bedThing), ...g.site.obstacles.map(obstacleThing)];

export const changeBed = (g: Garden, id: string, fn: (b: Bed) => Bed): Garden => ({ ...g, beds: g.beds.map((b) => (b.id === id ? fn(b) : b)) });

export const changeObstacle = (g: Garden, id: string, fn: (o: Obstacle) => Obstacle): Garden => ({
  ...g,
  site: { ...g.site, obstacles: g.site.obstacles.map((o) => (o.id === id ? fn(o) : o)) },
});

export const addBed = (g: Garden, bed: Bed): Garden => ({ ...g, beds: [...g.beds, bed] });
export const addObstacle = (g: Garden, o: Obstacle): Garden => ({ ...g, site: { ...g.site, obstacles: [...g.site.obstacles, o] } });

export function removeThing(g: Garden, { type, id }: ThingRef): Garden {
  if (type === 'bed') return { ...g, beds: g.beds.filter((b) => b.id !== id) };
  return { ...g, site: { ...g.site, obstacles: g.site.obstacles.filter((o) => o.id !== id) } };
}

export function moveThing(g: Garden, { type, id }: ThingRef, dx: number, dy: number): Garden {
  if (!dx && !dy) return g;
  return type === 'bed' ? changeBed(g, id, (b) => ({ ...b, x: b.x + dx, y: b.y + dy })) : changeObstacle(g, id, (o) => moveObstacle(o, dx, dy));
}

/** Turn a bed about its centre, to the nearest half degree. Its plantings keep their squares. */
export function turnBed(g: Garden, id: string, deg: number): Garden {
  const turned = normAngle(Math.round(deg * 2) / 2);
  return changeBed(g, id, (b) => ({ ...b, rotDeg: turned || undefined }));
}

export const newTree = (x: number, y: number, heightFt = 30): Obstacle => ({ id: uid('tree'), kind: 'tree', name: 'Tree', x, y, canopyRadiusFt: 10, heightFt, trunkHeightFt: 8, deciduous: true });
export const newBuilding = (points: Pt[]): Obstacle => ({ id: uid('bld'), kind: 'building', name: 'Building', heightFt: 20, points });
export const newFence = (x1: number, y1: number, x2: number, y2: number): Obstacle => ({ id: uid('fence'), kind: 'fence', name: 'Fence', x1, y1, x2, y2, heightFt: 6, transmittance: 0 });

/** The four corners of a box, for a building drawn or placed as one. */
export const boxAt = (x: number, y: number, w: number, d: number): Pt[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
