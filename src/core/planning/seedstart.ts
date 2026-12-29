// Starting crops from seed indoors: when to sow so the seedlings are the right age on plant-out day,
// how to germinate them, when to pot up and harden off — and whether the forecast says it's safe
// to plant out (frost, or cold nights for warm-season crops).
import type { BedPlanting, DailyWeather, Garden } from '../model/types.ts';
import { PLANT_BY_ID, type PlantType } from '../crops/plants.ts';
import { plantingInterval } from './occupancy.ts';
import { plantCount } from './bed.ts';
import { frostThresholdC } from '../crops/growth.ts';
import { addDays, isoDate, parseIso } from '../shared/util.ts';

const DAY = 86400000;

/** A transplant raised from your own seed indoors (not sown in the bed, not bought as seedlings). */
export function startsIndoors(pl: BedPlanting, plant: PlantType | undefined = PLANT_BY_ID[pl.plantId]): boolean {
  return !!plant && pl.method === 'transplant' && !pl.bought && plant.startIndoorsWeeks != null;
}

export type How = 'direct' | 'indoors' | 'bought';

export const HOW_LABEL: Record<How, string> = { direct: 'Sow seed in the bed', indoors: 'Start from seed indoors', bought: 'Buy plants' };

/** Ways this crop can go into a bed. */
export function howOptions(plant: PlantType): How[] {
  const out: How[] = [];
  if (plant.directSow || plant.fallSowWeeks != null) out.push('direct');
  if (plant.startIndoorsWeeks != null) out.push('indoors');
  if (plant.transplantWeeks != null) out.push('bought');
  return out.length ? out : ['direct'];
}

/** Planting fields for `pref` when the crop allows it, else its usual way (seed indoors when it can be, else sown, else bought plants). */
export function plantingHow(plant: PlantType, pref?: How): Pick<BedPlanting, 'method' | 'bought'> {
  const opts = howOptions(plant);
  const how = pref && opts.includes(pref) ? pref : opts.includes('indoors') ? 'indoors' : opts[0];
  return how === 'direct' ? { method: 'direct' } : how === 'indoors' ? { method: 'transplant' } : { method: 'transplant', bought: true };
}

export function howOf(pl: BedPlanting, plant: PlantType): How {
  return pl.method === 'direct' ? 'direct' : startsIndoors(pl, plant) ? 'indoors' : 'bought';
}

/**
 * Seedling age at plant-out, in weeks: the packet's "start N weeks before last frost" plus how long
 * after (or before) last frost the crop goes out — e.g. tomato 7 + 2 = 9 weeks, broccoli 7 − 2 = 5.
 */
export function seedlingWeeks(plant: PlantType): number {
  return Math.max(2, (plant.startIndoorsWeeks ?? 0) + (plant.transplantWeeks ?? 0));
}

/** When to sow indoors so the seedlings are ready on the plant-out date. */
export function sowIndoorsDate(plant: PlantType, plantOut: Date): Date {
  return addDays(plantOut, -Math.round(seedlingWeeks(plant) * 7));
}

const FRACTIONS: Record<number, string> = { 0.125: '⅛', 0.25: '¼', 0.5: '½', 0.75: '¾' };

/** 0.5 → `½"`, 1.5 → `1½"`, 4 → `4"` (to the nearest ⅛ inch). */
export function inchText(n: number): string {
  const x = Math.round(n * 8) / 8;
  const whole = Math.floor(x);
  const frac = FRACTIONS[x - whole] ?? '';
  return `${whole || !frac ? whole : ''}${frac}"`;
}

/** `½" deep`, or how to sow seed that needs light. '' for crops not grown from seed. */
export function sowDepthText(plant: PlantType): string {
  const d = plant.sowDepthIn;
  if (d == null) return '';
  return d === 0 ? 'on the surface, pressed in but not covered' : `${inchText(d)} deep`;
}

/** "Sow ¼" deep. Keep the soil at 75–85°F; sprouts in 7–14 days. Use a heat mat…" */
export function germText(plant: PlantType): string {
  const g = plant.germ;
  if (!g) return '';
  // The tip already says how to sow light-needing seed ("press it onto the surface", "barely cover").
  const depth = (plant.sowDepthIn ?? 1) <= 0.125 && g.tip && /surface|cover/i.test(g.tip) ? '' : sowDepthText(plant);
  return `${depth ? `Sow ${depth}. ` : ''}Keep the soil at ${g.soilF[0]}–${g.soilF[1]}°F; sprouts in ${g.days[0]}–${g.days[1]} days.${g.tip ? ` ${g.tip}` : ''}`;
}

export const SOW_INDOORS_HOW =
  'Sow 2 seeds per cell in damp seed-starting mix, at the depth given for each crop, and thin to the strongest. Once they’re up, give them 14–16 hours of bright light a day (lights 2–3" above the leaves) at about 65°F.';

/** Crops planted from cloves or seed pieces rather than seed. */
const SET_HOW: Record<string, string> = {
  garlic: 'cloves pointed end up, 2" deep',
  potato: 'seed pieces cut side down, 4" deep',
};

/**
 * Where the plants go in their square (square-foot spacing) — "9 per square in a 3 × 3 grid, 4" apart" — for
 * `n` plants of this crop in one square, or one plant in its larger spot.
 */
export function squareLayout(plant: PlantType, n: number): string {
  if (plant.span > 1) return `1 in the middle of each ${plant.span}×${plant.span} ft spot`;
  if (n <= 1) return '1 in the middle of each square';
  const k = Math.round(Math.sqrt(n));
  if (k * k === n) return `${n} per square in a ${k} × ${k} grid, ${inchText(12 / k)} apart`;
  if (n === 2) return '2 per square, 6" apart';
  if (n === 3) return '3 per square in a triangle, about 7" apart';
  if (n === 6) return '6 per square in two rows of 3, 4" apart';
  if (n === 8) return '8 per square in two rows of 4, 3" apart';
  return `${n} per square, spread evenly`;
}

/** How to put one planting into its square: the layout and, for seed sown in the bed, the depth. */
export function plantingGuide(pl: BedPlanting, plant: PlantType): string {
  const layout = squareLayout(plant, plantCount(pl, plant));
  if (pl.method !== 'direct') return `Set ${layout}.`;
  const set = SET_HOW[plant.id];
  if (set) return `Plant ${layout}: ${set}.`;
  const depth = sowDepthText(plant);
  // Big seeds (peas, beans, squash) sprout reliably; small ones get a pinch.
  const seeds = (plant.sowDepthIn ?? 0) >= 1 ? '1–2' : '2–3';
  return depth ? `Sow ${layout}, ${depth}: ${seeds} seeds a spot, then snip off all but the strongest.` : `Plant ${layout}.`;
}

export const HARDEN_OFF_STEPS = '1–2 hours outside in shade on day 1, a few more hours and some sun each day, out all day by day 5 and overnight by day 7.';

/** A week of toughening up; warm-season seedlings come in on nights below 50°F, cool-season ones below 40°F. */
export function hardenOffText(plant: PlantType): string {
  return `Over about a week: ${HARDEN_OFF_STEPS} Bring them in on nights below ${plant.season === 'warm' ? 50 : 40}°F.`;
}

export type SeedStatus = 'upcoming' | 'due' | 'late' | 'sown' | 'planted';

export interface SeedStartRow {
  key: string;
  plant: PlantType;
  plantingIds: string[];
  bedIds: string[];
  /** Plants needed in the beds. */
  plants: number;
  /** Cells or pots to sow, with spares for seeds that don't come up. */
  cells: number;
  /** Recommended indoor sowing date. */
  sow: Date;
  /** Earliest recorded indoor sowing. */
  sownOn?: string;
  /** Move into bigger pots (long-grown seedlings only). */
  potUp?: Date;
  hardenOff: Date;
  plantOut: Date;
  /** Usual seedling age at plant-out. */
  weeks: number;
  /** Age on plant-out day given the actual sowing date, when that's 2+ weeks off the usual age. */
  ageAtPlantOut?: number;
  status: SeedStatus;
}

/** Spares: a quarter more than needed, at least one. */
export const cellsFor = (plants: number) => Math.max(plants + 1, Math.ceil(plants * 1.25));

/** Everything to start indoors for a season, one row per crop and plant-out date, by sowing date. */
export function seedStartRows(garden: Garden, year: number, today: Date): SeedStartRow[] {
  const rows = new Map<string, SeedStartRow & { planted: number }>();
  for (const bed of garden.beds)
    for (const pl of bed.plantings) {
      const plant = PLANT_BY_ID[pl.plantId];
      if (pl.season !== year || !plant || !startsIndoors(pl, plant)) continue;
      const plantOut = plantingInterval(pl, garden.site).start;
      const key = `${plant.id}|${isoDate(plantOut)}`;
      let r = rows.get(key);
      if (!r) {
        const weeks = seedlingWeeks(plant);
        const sow = sowIndoorsDate(plant, plantOut);
        r = { key, plant, plantingIds: [], bedIds: [], plants: 0, cells: 0, sow, hardenOff: addDays(plantOut, -7), plantOut, weeks, status: 'upcoming', planted: 0 };
        if (weeks >= 7) r.potUp = addDays(sow, 21);
        rows.set(key, r);
      }
      r.plantingIds.push(pl.id);
      if (!r.bedIds.includes(bed.id)) r.bedIds.push(bed.id);
      r.plants += plantCount(pl, plant);
      if (pl.plantedOn) r.planted++;
      if (pl.sownIndoorsOn && (!r.sownOn || pl.sownIndoorsOn < r.sownOn)) r.sownOn = pl.sownIndoorsOn;
    }
  const t = isoDate(today);
  const out: SeedStartRow[] = [];
  for (const { planted, ...r } of rows.values()) {
    r.cells = cellsFor(r.plants);
    if (planted === r.plantingIds.length) r.status = 'planted';
    else if (r.sownOn) r.status = 'sown';
    else if (t < isoDate(addDays(r.sow, -3))) r.status = 'upcoming';
    else if (t <= isoDate(addDays(r.sow, 7))) r.status = 'due';
    else r.status = 'late';
    if (r.sownOn) {
      const age = (r.plantOut.getTime() - parseIso(r.sownOn).getTime()) / (7 * DAY);
      if (Math.abs(age - r.weeks) >= 2) r.ageAtPlantOut = Math.max(0, Math.round(age));
    }
    out.push(r);
  }
  return out.sort((a, b) => a.sow.getTime() - b.sow.getTime() || a.plant.name.localeCompare(b.plant.name));
}

/** Whole weeks since sowing. */
export const weeksOld = (sownOn: string, today: Date) => Math.max(0, Math.floor((today.getTime() - parseIso(sownOn).getTime()) / (7 * DAY)));

export interface PlantOutCheck {
  /** The last night in the window cold enough to hurt this crop. */
  frost?: { date: string; lowC: number };
  /** Warm-season crops: the last night below the crop's base temperature (they stall in cold soil). */
  cold?: { date: string; lowC: number };
}

/**
 * Forecast check for putting a crop in the ground: frost (at the crop's tolerance + 1°C margin, since
 * clear nights frost the ground before the air reads freezing) and, for frost-tender crops, chilly nights.
 */
export function plantOutCheck(plant: PlantType, days: DailyWeather[], fromIso: string, spanDays = 7): PlantOutCheck {
  const until = isoDate(addDays(parseIso(fromIso), spanDays));
  const win = days.filter((d) => d.date >= fromIso && d.date <= until && Number.isFinite(d.tMinC));
  const out: PlantOutCheck = {};
  const frostAt = frostThresholdC(plant) + 1;
  const fr = [...win].reverse().find((d) => d.tMinC <= frostAt);
  if (fr) out.frost = { date: fr.date, lowC: Math.min(...win.filter((d) => d.date <= fr.date).map((d) => d.tMinC)) };
  if (plant.frost === 'tender') {
    const cold = [...win].reverse().find((d) => d.tMinC < plant.baseTempC);
    if (cold) out.cold = { date: cold.date, lowC: Math.min(...win.filter((d) => d.date <= cold.date).map((d) => d.tMinC)) };
  }
  return out;
}
