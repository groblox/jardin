// Auto-fill: what goes in and what comes out. A "unit" is what one click on the Beds grid plants: a square
// (perSquare plants) for ordinary crops, a span × span block (one plant) for sprawlers.
import type { Bed, BedPlanting, Site } from '../../model/types.ts';
import { PLANT_BY_ID, type PlantType } from '../../crops/plants.ts';
import { type Warning } from '../bed.ts';
import { bedToMap } from '../../site/bedgeo.ts';
import { sampleMap } from '../../sun/placement.ts';
import type { SunMap } from '../../sun/sunmap.ts';
import { cellsOf } from '../occupancy.ts';
import { type How } from '../seedstart.ts';

export interface FillBed {
  bed: Bed;
  /** Hours of direct sun a square gets (season average). Absent = unknown, so sun is not checked. */
  sunAt?: (col: number, row: number) => number;
}

export interface FillOptions {
  site: Site;
  /** The season being planned (year of its spring last frost). */
  season: number;
  /** Nothing is planned before this date (today); absent for a season that is already over. */
  notBefore?: Date;
  /** How new plantings start; absent = each crop's usual way. */
  how?: How;
}

/** A crop to place and how many plants of it. */
export interface Wanted {
  plantId: string;
  plants: number;
  reason?: string;
}

/** How a crop came to be in the plan. */
export type Role = 'pick' | 'suggested' | 'before' | 'follow';

export interface Proposal {
  bedId: string;
  planting: BedPlanting;
  /** A crop the gardener picked, one chosen to fill the space left, an early-spring crop ahead of a summer one, or a cool-season crop that follows a summer one. */
  role: Role;
  /** Companions growing beside it. */
  near: string[];
  /** For a 'before' crop: the crops (catalogue ids) in its squares that go in after it finishes. */
  before?: string[];
  /** For a 'follow' crop: the crops (catalogue ids) in its squares that it goes in after. */
  after?: string[];
}

export interface CropResult {
  plantId: string;
  role: Role;
  wanted: number;
  placed: number;
  squares: number;
  /** Why this crop, and why this many (from Claude or the built-in estimate). */
  reason?: string;
  /** Set when fewer were placed than wanted: why not. */
  shortfall?: string;
}

export interface FillPlan {
  proposals: Proposal[];
  crops: CropResult[];
  /** Squares still empty after the plan, by bed id. */
  emptyLeft: Record<string, number>;
  /** Checks the plan would raise on the Beds page that were not there before. */
  newWarnings: { bedId: string; warning: Warning }[];
}

export const squaresPerPlant = (p: PlantType) => (p.span > 1 ? p.span * p.span : 1 / p.perSquare);

export const unitsFor = (p: PlantType, plants: number) => Math.max(1, p.span > 1 ? Math.round(plants) : Math.ceil(plants / p.perSquare));

export const squaresFor = (p: PlantType, plants: number) => unitsFor(p, plants) * p.span * p.span;

export const plantsPerUnit = (p: PlantType) => (p.span > 1 ? 1 : p.perSquare);

export const sizeOf = (bed: Bed) => ({ w: Math.max(0, Math.round(bed.widthFt)), h: Math.max(0, Math.round(bed.lengthFt)) });

/** Squares with nothing planned in them for the season. */
export function emptySquares(bed: Bed, season: number): number {
  const { w, h } = sizeOf(bed);
  const used = new Set<number>();
  for (const pl of bed.plantings)
    if (pl.season === season && PLANT_BY_ID[pl.plantId]) for (const [c, r] of cellsOf(pl)) if (c >= 0 && r >= 0 && c < w && r < h) used.add(r * w + c);
  return w * h - used.size;
}

/** Sun hours for each square of a bed: from the sun map when there is one, else the bed's own average. */
export function bedSunAt(bed: Bed, map: SunMap | null | undefined): ((col: number, row: number) => number) | undefined {
  if (map) return (c, r) => sampleMap(map, 'sunHours', ...bedToMap(bed, c + 0.5, r + 0.5));
  const avg = bed.analysis?.sunHours;
  return avg != null ? () => avg : undefined;
}
