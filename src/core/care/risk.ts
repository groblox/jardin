// What the pest and disease models have in common. Thresholds are approximate figures published by US
// land-grant extension services; local timing varies, so the app frames them as "scout now" prompts
// rather than certainties.
import type { Garden } from '../model/types.ts';
import { PLANT_BY_ID } from '../crops/plants.ts';
import { seasonOfDate } from '../planning/occupancy.ts';

export type RiskLevel = 'low' | 'watch' | 'high';

export interface RiskItem {
  id: string;
  kind: 'pest' | 'disease' | 'weather';
  name: string;
  icon: string;
  crops: string[];
  level: RiskLevel;
  headline: string;
  action: string;
  detail?: string;
  /** Degree-day progress for pests. */
  progress?: { dd: number; next?: number; nextLabel?: string; eta?: string; base: number };
}

/** Crops in (or headed for) the ground in the current season. */
export function activeCrops(garden: Garden, today: Date): Set<string> {
  const season = seasonOfDate(garden.site, today);
  const ids = new Set<string>();
  for (const b of garden.beds)
    for (const pl of b.plantings) {
      const p = PLANT_BY_ID[pl.plantId];
      if (!p || pl.removedOn) continue;
      if (pl.season === season || (p.perennial && pl.plantedOn)) ids.add(pl.plantId);
    }
  return ids;
}

export const RISK_ORDER: Record<RiskLevel, number> = { high: 0, watch: 1, low: 2 };
