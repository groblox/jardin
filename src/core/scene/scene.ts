// The yard as a list of solids for the 3D view: plain data, in map feet (x right, y down, z up). The engine
// only has to draw it, so what the 3D view shows can be checked without a screen.
import { PLANT_BY_ID, type PlantType } from '../crops/plants.ts';
import type { BuildingObstacle, FenceObstacle, Garden, Pt, TreeObstacle } from '../model/types.ts';
import { cellsOf, plantingInterval } from '../planning/occupancy.ts';
import { clamp, daysBetween, isoDate } from '../shared/util.ts';
import { bedToMap } from '../site/bedgeo.ts';
import { lotPolygon } from '../site/lot.ts';
import { leafOn } from '../sun/transmission.ts';

export interface SceneTree extends TreeObstacle {
  /** False when a deciduous tree is bare on the scene's date. */
  leafy: boolean;
}

export interface SceneBed {
  id: string;
  name: string;
  /** The bed's centre on the map. */
  x: number;
  y: number;
  widthFt: number;
  lengthFt: number;
  heightFt: number;
  rotDeg: number;
  mulched: boolean;
}

/** One planting standing in its square (or squares) on the scene's date. */
export interface SceneCrop {
  plantingId: string;
  bedId: string;
  plantId: string;
  /** Middle of its squares, on the map. */
  x: number;
  y: number;
  /** Top of the bed it grows in. */
  z: number;
  heightFt: number;
  /** Width of its foliage. */
  spreadFt: number;
}

export interface SceneModel {
  widthFt: number;
  depthFt: number;
  northDeg: number;
  lot: Pt[];
  buildings: BuildingObstacle[];
  trees: SceneTree[];
  fences: FenceObstacle[];
  beds: SceneBed[];
  crops: SceneCrop[];
}

/** How big a crop has grown `days` after going in, from a seedling (0.15) to full size (1). */
export const grownFraction = (plant: PlantType, days: number): number => clamp(days / (plant.daysToMaturity * 0.7), 0.15, 1);

export function buildScene(garden: Garden, date: Date): SceneModel {
  const { site } = garden;
  const leaves = leafOn(site, date);
  const crops: SceneCrop[] = [];
  for (const bed of garden.beds)
    for (const pl of bed.plantings) {
      const plant = PLANT_BY_ID[pl.plantId];
      if (!plant) continue;
      const iv = plantingInterval(pl, site);
      if (date < iv.start || date >= iv.end) continue;
      const cells = cellsOf(pl);
      if (cells.some(([c, r]) => c < 0 || r < 0 || c >= Math.round(bed.widthFt) || r >= Math.round(bed.lengthFt))) continue;
      const [x, y] = bedToMap(bed, pl.col + plant.span / 2, pl.row + plant.span / 2);
      const grown = grownFraction(plant, daysBetween(iv.start, date));
      crops.push({ plantingId: pl.id, bedId: bed.id, plantId: plant.id, x, y, z: bed.heightFt, heightFt: Math.max(0.2, plant.heightFt * grown), spreadFt: plant.span * (0.45 + 0.5 * grown) });
    }
  return {
    widthFt: site.widthFt,
    depthFt: site.depthFt,
    northDeg: site.northDeg,
    lot: lotPolygon(site),
    buildings: site.obstacles.filter((o) => o.kind === 'building'),
    trees: site.obstacles.filter((o) => o.kind === 'tree').map((t) => ({ ...t, leafy: !t.deciduous || leaves })),
    fences: site.obstacles.filter((o) => o.kind === 'fence'),
    beds: garden.beds.map((b) => ({
      id: b.id, name: b.name, x: b.x + b.widthFt / 2, y: b.y + b.lengthFt / 2,
      widthFt: b.widthFt, lengthFt: b.lengthFt, heightFt: b.heightFt, rotDeg: b.rotDeg ?? 0, mulched: b.mulched,
    })),
    crops,
  };
}

/** Changes when, and only when, the solids do: the engine rebuilds its meshes on it. */
export function sceneKey(garden: Garden, date: Date): string {
  const { site, beds } = garden;
  return JSON.stringify([
    isoDate(date), site.widthFt, site.depthFt, site.northDeg, site.boundary, site.obstacles, site.lastFrost, site.firstFrost, site.lat,
    beds.map((b) => [b.id, b.name, b.x, b.y, b.widthFt, b.lengthFt, b.heightFt, b.rotDeg, b.mulched, b.plantings.map((p) => [p.id, p.plantId, p.col, p.row, p.season, p.method, p.plannedOn, p.plantedOn, p.removedOn])]),
  ]);
}

/** The tallest thing on the site, feet (at least a person's height, so an empty yard still has some air). */
export function sceneHeight(m: SceneModel): number {
  return Math.max(6, ...m.buildings.map((b) => b.heightFt), ...m.trees.map((t) => t.heightFt), ...m.fences.map((f) => f.heightFt), ...m.crops.map((c) => c.z + c.heightFt));
}
