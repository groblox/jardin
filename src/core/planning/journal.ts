// Garden journal helpers: harvest totals vs. expectations, and per-crop records.
import type { Garden, JournalEntry } from '../model/types.ts';
import { PLANT_BY_ID } from '../crops/plants.ts';
import { seasonOfDate } from './occupancy.ts';
import { parseIso } from '../shared/util.ts';

export type HarvestUnit = NonNullable<JournalEntry['unit']>;
export const HARVEST_UNITS: readonly HarvestUnit[] = ['lb', 'oz', 'kg', 'g', 'count', 'bunch'];

const TO_LB: Record<string, number> = { lb: 1, oz: 1 / 16, kg: 2.20462, g: 0.00220462 };

export function harvestLb(e: JournalEntry): number | null {
  if (e.kind !== 'harvest' || e.qty == null || !e.unit) return null;
  const f = TO_LB[e.unit];
  return f ? e.qty * f : null;
}

export interface CropYield {
  plantId: string;
  harvestedLb: number;
  /** Picked and counted instead of weighed. */
  harvestedCount: number;
  harvestedBunches: number;
  entries: number;
  squares: number;
  expectedLb: number;
}

/**
 * Harvest totals per crop for a season, with expected yield from the plan. A harvest counts towards
 * one season only, by the same rule as the Journal's entry list and total (`seasonOfDate`).
 */
export function seasonYields(garden: Garden, season: number): CropYield[] {
  const by = new Map<string, CropYield>();
  const get = (id: string) => {
    if (!by.has(id)) by.set(id, { plantId: id, harvestedLb: 0, harvestedCount: 0, harvestedBunches: 0, entries: 0, squares: 0, expectedLb: 0 });
    return by.get(id)!;
  };
  for (const bed of garden.beds)
    for (const pl of bed.plantings) {
      const plant = PLANT_BY_ID[pl.plantId];
      if (!plant || pl.season !== season || plant.yieldLbPerSqFt === 0) continue;
      const y = get(plant.id);
      y.squares += plant.span * plant.span;
      y.expectedLb += plant.yieldLbPerSqFt * plant.span * plant.span;
    }
  for (const e of garden.journal) {
    if (e.kind !== 'harvest' || seasonOfDate(garden.site, parseIso(e.date)) !== season) continue;
    const id = e.plantId ?? garden.beds.flatMap((b) => b.plantings).find((p) => p.id === e.plantingId)?.plantId;
    if (!id) continue;
    const y = get(id);
    y.entries++;
    const lb = harvestLb(e);
    if (lb != null) y.harvestedLb += lb;
    else if (e.unit === 'bunch') y.harvestedBunches += e.qty ?? 0;
    else y.harvestedCount += e.qty ?? 0;
  }
  return [...by.values()].sort((a, b) => b.harvestedLb - a.harvestedLb || b.expectedLb - a.expectedLb);
}

/** What was picked, in words: "2.5 lb + 12 ct + 2 bunches". Empty when nothing was. */
export function pickedText(y: Pick<CropYield, 'harvestedLb' | 'harvestedCount' | 'harvestedBunches'>): string {
  const parts = [
    y.harvestedLb ? `${y.harvestedLb.toFixed(1)} lb` : '',
    y.harvestedCount ? `${y.harvestedCount} ct` : '',
    y.harvestedBunches ? `${y.harvestedBunches} bunch${y.harvestedBunches === 1 ? '' : 'es'}` : '',
  ];
  return parts.filter(Boolean).join(' + ');
}

/** The unit this crop was last measured in, so a new entry starts with it. */
export function usualUnit(garden: Garden, plantId: string | undefined): HarvestUnit {
  const last = garden.journal.filter((e) => e.kind === 'harvest' && e.unit && plantId && e.plantId === plantId).sort((a, b) => b.date.localeCompare(a.date))[0];
  return last?.unit ?? 'lb';
}

/** Most recent treatment date for a crop (resets disease-pressure accumulators). */
export function lastTreatment(garden: Garden, plantIds: string[]): string | undefined {
  return garden.journal
    .filter((e) => e.kind === 'treatment' && (!e.plantId || plantIds.includes(e.plantId)))
    .map((e) => e.date)
    .sort()
    .pop();
}

export const JOURNAL_KINDS: { id: JournalEntry['kind']; label: string; icon: string }[] = [
  { id: 'harvest', label: 'Harvest', icon: '🧺' },
  { id: 'note', label: 'Observation', icon: '📝' },
  { id: 'pest', label: 'Pest seen', icon: '🐛' },
  { id: 'disease', label: 'Disease seen', icon: '🍂' },
  { id: 'treatment', label: 'Treatment / spray', icon: '🧴' },
  { id: 'fertilize', label: 'Fed / side-dressed', icon: '🌾' },
  { id: 'amend', label: 'Soil amended', icon: '🪣' },
  { id: 'sow', label: 'Sowed / planted', icon: '🌱' },
  { id: 'other', label: 'Other', icon: '•' },
];

/** Is anything in the ground that could be picked (planted, not pulled, a crop that yields)? */
export function somethingToHarvest(garden: Garden, todayIso: string): boolean {
  return garden.beds.some((b) =>
    b.plantings.some((p) => {
      const plant = PLANT_BY_ID[p.plantId];
      return !!plant && plant.yieldLbPerSqFt > 0 && !!p.plantedOn && p.plantedOn <= todayIso && !p.removedOn;
    }),
  );
}

/**
 * The type a new journal entry starts as: the one used last (remembered by the page), else a harvest
 * while something is growing and a note otherwise. `allowHarvest: false` (the quick note) never gives
 * a harvest, which needs a quantity.
 */
export function defaultJournalKind(garden: Garden, todayIso: string, last?: string | null, allowHarvest = true): JournalEntry['kind'] {
  const known = JOURNAL_KINDS.find((k) => k.id === last && (allowHarvest || k.id !== 'harvest'));
  if (known) return known.id;
  return allowHarvest && somethingToHarvest(garden, todayIso) ? 'harvest' : 'note';
}
