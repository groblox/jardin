// Crop rotation: the same family should not come back to the same squares too soon.
import { plantingInterval, cellsOf, sharesCell } from './occupancy.ts';
import type { Bed, BedPlanting, Site } from '../model/types.ts';
import { PLANT_BY_ID, ROTATION_YEARS, type PlantType } from '../crops/plants.ts';

export interface RotationIssue {
  plantingId: string;
  level: 'warn' | 'info';
  message: string;
}

/** Same-family crops in the same squares within the family's rotation interval. */
export function rotationIssues(bed: Bed, site: Site, season?: number): RotationIssue[] {
  const out: RotationIssue[] = [];
  for (const pl of bed.plantings) {
    if (season != null && pl.season !== season) continue;
    const plant = PLANT_BY_ID[pl.plantId];
    if (!plant) continue;
    const years = ROTATION_YEARS[plant.family] ?? 0;
    if (!years || plant.perennial) continue;
    const myStart = plantingInterval(pl, site).start;
    const cells = cellsOf(pl);
    let worst: { pl: BedPlanting; plant: PlantType } | null = null;
    let sameSeason: PlantType | null = null;
    for (const other of bed.plantings) {
      if (other.id === pl.id) continue;
      const op = PLANT_BY_ID[other.plantId];
      if (!op || op.family !== plant.family || !sharesCell(cellsOf(other), cells)) continue;
      const oStart = plantingInterval(other, site).start;
      if (oStart >= myStart) continue;
      if (other.season === pl.season) sameSeason = op;
      else if (pl.season - other.season < years && (!worst || other.season > worst.pl.season)) worst = { pl: other, plant: op };
    }
    if (worst)
      out.push({ plantingId: pl.id, level: 'warn', message: `${plant.name}: ${plant.family} (${worst.plant.name}) grew here in ${worst.pl.season} — wait ${years} years between ${familyName(plant.family)} to break disease cycles` });
    else if (sameSeason)
      out.push({ plantingId: pl.id, level: 'info', message: `${plant.name} follows ${sameSeason.name} (same family) in the same squares this season — refresh with compost` });
  }
  return out;
}

export function familyName(f: string): string {
  return (
    {
      Solanaceae: 'nightshades', Brassicaceae: 'brassicas', Cucurbitaceae: 'cucurbits', Amaryllidaceae: 'alliums',
      Fabaceae: 'legumes', Apiaceae: 'carrot-family crops', Amaranthaceae: 'beet/spinach-family crops', Asteraceae: 'lettuce-family crops',
      Poaceae: 'grasses', Lamiaceae: 'mints', Rosaceae: 'rose-family crops',
    } as Record<string, string>
  )[f] ?? f;
}
