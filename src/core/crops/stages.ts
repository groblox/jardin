// How far along a planting is, and how thirsty that makes it (FAO-56 crop coefficients).
import { type PlantType } from './plants.ts';
import { clamp, lerp, parseIso, daysBetween } from '../shared/util.ts';

/** Ground shaded by a crop's canopy, in squares: tall/trellised crops spread beyond their square. */
export function canopySquares(plant: PlantType): number {
  const base = plant.span * plant.span;
  return base * Math.min(2.5, 1 + 0.25 * Math.max(0, plant.heightFt - 1.5));
}

export type Stage = 'planned' | 'initial' | 'development' | 'mid' | 'late' | 'done';

export function stageAt(plant: PlantType, plantedOn: string | undefined, method: 'direct' | 'transplant', date: Date, progressOverride?: number) {
  if (!plantedOn) return { stage: 'planned' as Stage, frac: 0, kc: 0 };
  const days = daysBetween(parseIso(plantedOn), date);
  if (days < 0) return { stage: 'planned' as Stage, frac: 0, kc: 0 };
  const offset = method === 'transplant' ? 0.12 : 0;
  const frac = progressOverride ?? offset + days / plant.daysToMaturity;
  const [ki, km, ke] = plant.kc;
  const endFrac = 1 + plant.harvestDays / plant.daysToMaturity;
  let stage: Stage;
  let kc: number;
  if (frac < 0.2) [stage, kc] = ['initial', ki];
  else if (frac < 0.45) [stage, kc] = ['development', lerp(ki, km, (frac - 0.2) / 0.25)];
  else if (frac < 0.85) [stage, kc] = ['mid', km];
  else if (frac < endFrac || plant.perennial) [stage, kc] = ['late', lerp(km, ke, clamp((frac - 0.85) / (endFrac - 0.85), 0, 1))];
  else [stage, kc] = ['done', 0];
  return { stage, frac, kc };
}
