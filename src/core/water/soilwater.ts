// What a bed’s soil can hold and how fast its crops use it.
import { stageAt, canopySquares } from '../crops/stages.ts';
import type { Bed, SoilType } from '../model/types.ts';
import { PLANT_BY_ID } from '../crops/plants.ts';
import { clamp, parseIso, GAL_PER_IN_SQFT, mmToIn } from '../shared/util.ts';

export const SOILS: Record<SoilType, { label: string; fc: number; wp: number }> = {
  sand: { label: 'Sand', fc: 0.1, wp: 0.04 },
  'sandy-loam': { label: 'Sandy loam', fc: 0.18, wp: 0.08 },
  loam: { label: 'Loam', fc: 0.28, wp: 0.12 },
  'clay-loam': { label: 'Clay loam', fc: 0.34, wp: 0.18 },
  clay: { label: 'Clay', fc: 0.4, wp: 0.24 },
  'raised-mix': { label: 'Raised-bed mix (compost/peat/vermiculite)', fc: 0.38, wp: 0.12 },
};

/** Default fraction of available water that may be used before plants are stressed. */
export const MAD = 0.5;

/**
 * FAO-56 (Table 22) depletion fractions p: how much of the available water a crop can use
 * before it starts to suffer. Shallow-rooted greens are far less forgiving than squash.
 */
export const MAD_BY_PLANT: Record<string, number> = {
  tomato: 0.4, 'cherry-tomato': 0.4, pepper: 0.3, eggplant: 0.45, potato: 0.35, lettuce: 0.3, 'leaf-lettuce': 0.3,
  spinach: 0.2, kale: 0.45, chard: 0.45, broccoli: 0.45, cabbage: 0.45, cauliflower: 0.45, carrot: 0.35, beet: 0.5,
  radish: 0.3, turnip: 0.5, onion: 0.3, scallion: 0.3, garlic: 0.3, leek: 0.3, pea: 0.35, bean: 0.45, 'pole-bean': 0.45,
  cucumber: 0.5, zucchini: 0.5, 'winter-squash': 0.5, melon: 0.4, corn: 0.5, basil: 0.4, parsley: 0.4, cilantro: 0.4,
  dill: 0.4, chive: 0.3, mint: 0.4, thyme: 0.5, sage: 0.5, strawberry: 0.2, marigold: 0.5, nasturtium: 0.5, sunflower: 0.45,
  // FAO-56 Table 22 where listed (sweet potato 0.65, groundnut 0.5, celery 0.2, watermelon 0.4, pumpkin 0.35); else by similar crop.
  jalapeno: 0.3, cayenne: 0.3, habanero: 0.3, poblano: 0.3, 'banana-pepper': 0.3, tomatillo: 0.4, okra: 0.5,
  'sweet-potato': 0.65, peanut: 0.5, 'brussels-sprouts': 0.45, kohlrabi: 0.45, 'bok-choy': 0.3, collards: 0.45, arugula: 0.3,
  celery: 0.2, parsnip: 0.35, fennel: 0.4, asparagus: 0.45, pumpkin: 0.35, watermelon: 0.4, rosemary: 0.6, oregano: 0.5,
  lavender: 0.6, bay: 0.5,
  // Pulses 0.45 (FAO-56), soybean 0.5, faba 0.45; squash/cucurbits as their kin; leafy Asian greens as bok choy; nightshades as tomatillo.
  cowpea: 0.45, 'yardlong-bean': 0.45, fava: 0.45, edamame: 0.5, 'malabar-spinach': 0.4, amaranth: 0.4, butternut: 0.5,
  'yellow-squash': 0.5, mizuna: 0.3, daikon: 0.3, 'napa-cabbage': 0.45, 'ground-cherry': 0.4, 'bitter-melon': 0.45,
  'sour-gherkin': 0.5, 'garden-huckleberry': 0.4,
};

function active(pl: Bed['plantings'][number], date: Date): boolean {
  if (!pl.plantedOn || parseIso(pl.plantedOn) > date) return false;
  return !(pl.removedOn && date >= parseIso(pl.removedOn));
}

/** The bed is watered as one zone, so the most drought-sensitive crop growing sets the refill point. */
export function bedMad(bed: Bed, date: Date): number {
  let m = Infinity;
  for (const pl of bed.plantings) if (PLANT_BY_ID[pl.plantId] && active(pl, date)) m = Math.min(m, MAD_BY_PLANT[pl.plantId] ?? MAD);
  return Number.isFinite(m) ? m : MAD;
}

export function bedAreaSqFt(bed: Bed) {
  return bed.widthFt * bed.lengthFt;
}

/** Effective root-zone depth (inches), limited by bed soil depth. */
export function rootZoneIn(bed: Bed): number {
  let maxRoot = 0;
  for (const pl of bed.plantings) {
    const p = PLANT_BY_ID[pl.plantId];
    if (p && pl.plantedOn && !pl.removedOn) maxRoot = Math.max(maxRoot, p.rootDepthIn);
  }
  return clamp(maxRoot || 8, 6, Math.max(6, bed.soilDepthIn));
}

/** Total available water in the root zone, mm. */
export function tawMm(bed: Bed): number {
  const s = SOILS[bed.soil];
  return (s.fc - s.wp) * rootZoneIn(bed) * 25.4;
}

/** Area-weighted crop coefficient for the whole bed (bare/mulched soil for empty squares). */
export function bedKc(bed: Bed, date: Date): number {
  const area = Math.max(1, Math.round(bed.widthFt) * Math.round(bed.lengthFt));
  const bare = bed.mulched ? 0.15 : 0.35;
  let covered = 0;
  let sum = 0;
  for (const pl of bed.plantings) {
    const p = PLANT_BY_ID[pl.plantId];
    if (!p) continue;
    if (pl.removedOn && date >= parseIso(pl.removedOn)) continue;
    const st = stageAt(p, pl.plantedOn, pl.method, date);
    if (st.stage === 'planned' || st.stage === 'done') continue;
    // Canopy grows from its own square(s) toward full spread by mid-season.
    const grow = Math.min(1, Math.max(0, (st.frac - 0.1) / 0.4));
    const sq = p.span * p.span + (canopySquares(p) - p.span * p.span) * grow;
    covered += sq;
    sum += Math.max(st.kc, bare) * sq;
  }
  if (covered > area) {
    // Overlapping canopies can't shade more ground than the bed has.
    sum *= area / covered;
    covered = area;
  }
  return (sum + Math.max(0, area - covered) * bare) / area;
}

export function minutesForDepth(bed: Bed, depthMm: number): number {
  const gal = mmToIn(depthMm) * bedAreaSqFt(bed) * GAL_PER_IN_SQFT;
  return gal / Math.max(0.01, bed.irrigation.flowGpm) / clamp(bed.irrigation.efficiency, 0.1, 1);
}

export function depthForMinutes(bed: Bed, minutes: number): number {
  const gal = minutes * bed.irrigation.flowGpm * clamp(bed.irrigation.efficiency, 0.1, 1);
  return (gal / GAL_PER_IN_SQFT / Math.max(0.1, bedAreaSqFt(bed))) * 25.4;
}

export function gallonsForDepth(bed: Bed, depthMm: number): number {
  return mmToIn(depthMm) * bedAreaSqFt(bed) * GAL_PER_IN_SQFT;
}

/** Convert a raw moisture reading into fraction of available water (1 = field capacity). */
export function sensorToFraction(bed: Bed, reading: number): number {
  const { sensorDry, sensorWet } = bed.irrigation;
  if (sensorWet === sensorDry) return 0.5;
  return clamp((reading - sensorDry) / (sensorWet - sensorDry), 0, 1.2);
}

/** ET scaling for a bed from its cached sun analysis: shaded beds lose less water. */
export function etScaleFor(bed: Bed): number {
  const a = bed.analysis;
  if (!a || !a.maxSunHours) return 1;
  return 0.5 + 0.5 * clamp(a.sunHours / a.maxSunHours, 0, 1);
}
