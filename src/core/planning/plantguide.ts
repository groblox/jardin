// The crop guide in short sentences, for the crop picker and the planting panel.
import { PLANT_BY_ID, ROTATION_YEARS, type PlantType } from '../crops/plants.ts';
import { sowDepthText } from './seedstart.ts';

const FEEDER_LABEL: Record<PlantType['feeder'], string> = {
  heavy: 'heavy feeder',
  medium: 'medium feeder',
  light: 'light feeder',
  fixer: 'nitrogen fixer',
};

const FROST_LABEL: Record<PlantType['frost'], string> = {
  tender: 'frost-tender',
  'half-hardy': 'half-hardy',
  hardy: 'frost-hardy',
};

/** Format height like `5 ft` or `0.8 ft` → `10"` cleanly. */
function heightText(ft: number): string {
  if (ft < 1) return `${Math.round(ft * 12)}" tall`;
  const rounded = Math.round(ft * 2) / 2;
  return `${rounded} ft tall`;
}

/**
 * Compact factual summary derived from `PlantType` so guide views never duplicate or drift from
 * structured crop metadata.
 */
export function plantGuideFacts(plant: PlantType, opts: { hideSun?: boolean } = {}): string[] {
  const out: string[] = [];
  out.push(plant.perennial ? 'perennial' : `${plant.season}-season`);
  out.push(FROST_LABEL[plant.frost]);
  if (!opts.hideSun) {
    out.push(plant.minSunHours === plant.idealSunHours ? `${plant.minSunHours}h sun` : `${plant.minSunHours}–${plant.idealSunHours}h sun`);
  }
  out.push(FEEDER_LABEL[plant.feeder]);
  out.push(`pH ${plant.ph[0].toFixed(1)}–${plant.ph[1].toFixed(1)}`);
  out.push(heightText(plant.heightFt));
  out.push(`${plant.rootDepthIn}" roots`);
  return out;
}

/** Rotation years for this plant's family, or undefined when rotation isn't needed (e.g. perennial herbs). */
export function rotationYearsFor(plant: PlantType): number | undefined {
  return plant.perennial ? undefined : ROTATION_YEARS[plant.family];
}

/**
 * Compact sowing/germination prefix derived from `PlantType` (`sowDepthIn` and `germ`), omitting
 * parts already displayed directly above the disclosure.
 */
export function sowingBasics(plant: PlantType, opts: { hideDepth?: boolean; hideGerm?: boolean } = {}): string {
  const g = plant.germ;
  if (!g) return '';
  const bits: string[] = [];
  if (!opts.hideDepth && !opts.hideGerm) {
    const depth = sowDepthText(plant);
    if (depth) bits.push(`Sow ${depth}`);
  }
  if (!opts.hideGerm) {
    bits.push(`${bits.length ? 'soil' : 'Soil'} ${g.soilF[0]}–${g.soilF[1]}°F (${g.days[0]}–${g.days[1]} days to sprout)`);
  }
  return bits.length ? `${bits.join(' · ')}.` : '';
}

/** Resolve companion / avoid IDs to readable plant names. */
export function plantNames(ids: string[]): string[] {
  return ids.map((id) => PLANT_BY_ID[id]?.name ?? id);
}
