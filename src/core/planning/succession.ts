// What comes next: crops that can follow another, repeat sowings, and last year’s plan drawn again.
import { plantingInterval, plantingStart, cellsOf, sharesCell, overlaps } from './occupancy.ts';
import { scheduleSlot } from './slots.ts';
import { rotationIssues, familyName } from './rotation.ts';
import type { Bed, BedPlanting, Site } from '../model/types.ts';
import { PLANTS, PLANT_BY_ID, ROTATION_YEARS, type PlantType } from '../crops/plants.ts';
import { addDays, isoDate, parseIso } from '../shared/util.ts';

export interface FollowOn {
  plant: PlantType;
  method: BedPlanting['method'];
  start: Date;
  score: number;
  why: string;
}

/** Crops that can go into a planting's squares after it finishes, best first. */
export function followOns(bed: Bed, site: Site, pl: BedPlanting, limit = 8): FollowOn[] {
  const prev = PLANT_BY_ID[pl.plantId];
  if (!prev || prev.perennial) return [];
  const iv = plantingInterval(pl, site);
  const out: FollowOn[] = [];
  for (const plant of PLANTS) {
    if (plant.perennial || plant.span > prev.span || plant.yieldLbPerSqFt === 0) continue;
    for (const method of ['direct', 'transplant'] as const) {
      if (method === 'transplant' && plant.transplantWeeks == null) continue;
      if (method === 'direct' && !plant.directSow && plant.fallSowWeeks == null) continue;
      const res = scheduleSlot(bed, site, plant, method, pl.col, pl.row, pl.season, { earliest: iv.end });
      if (!res.ok) continue;
      const gap = (res.start.getTime() - iv.end.getTime()) / 86400000;
      let score = 10 - gap / 7;
      const why: string[] = [];
      if (plant.family === prev.family) score -= 8;
      else why.push('different family');
      if (prev.feeder === 'heavy' && (plant.feeder === 'fixer' || plant.feeder === 'light')) {
        score += 3;
        why.push(plant.feeder === 'fixer' ? 'legume rebuilds nitrogen after a heavy feeder' : 'light feeder after a heavy feeder');
      }
      if (prev.feeder === 'fixer' && plant.feeder === 'heavy') {
        score += 3;
        why.push('uses nitrogen left by the legume');
      }
      if (gap > 21) why.push(`${Math.round(gap)} days gap`);
      out.push({ plant, method, start: res.start, score, why: why.join(' · ') || 'fits the gap' });
      break;
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

export type SuccessionResult = { ok: true; col: number; row: number; start: Date } | { ok: false; reason: string };

/**
 * Plan the next succession sowing of a crop: the same crop `successionDays` after the latest
 * planting in its chain (same crop, bed and season, starting no earlier than `pl`), in the free
 * square nearest to `pl`. Repeated calls extend the chain.
 */
export function nextSuccession(bed: Bed, site: Site, pl: BedPlanting): SuccessionResult {
  const plant = PLANT_BY_ID[pl.plantId];
  if (!plant) return { ok: false, reason: 'Unknown crop' };
  if (plant.perennial) return { ok: false, reason: `${plant.name} is perennial — no successions needed` };
  const gap = plant.successionDays ?? 14;
  const first = plantingStart(pl, site);
  const lastStart = bed.plantings
    .filter((p) => p.plantId === pl.plantId && p.season === pl.season)
    .map((p) => plantingStart(p, site))
    .filter((d) => d >= first)
    .reduce((a, b) => (b > a ? b : a), first);
  const earliest = addDays(lastStart, gap);
  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  const squares: [number, number][] = [];
  for (let r = 0; r + plant.span <= h; r++) for (let c = 0; c + plant.span <= w; c++) squares.push([c, r]);
  squares.sort((a, b) => Math.hypot(a[0] - pl.col, a[1] - pl.row) - Math.hypot(b[0] - pl.col, b[1] - pl.row) || a[1] - b[1] || a[0] - b[0]);
  let best: { col: number; row: number; start: Date } | null = null;
  let lastReason = `No square is free for another ${plant.name} sowing`;
  for (const [c, r] of squares) {
    const res = scheduleSlot(bed, site, plant, pl.method, c, r, pl.season, { earliest });
    if (!res.ok) {
      lastReason = res.reason;
      continue;
    }
    // Close to the intended date wins outright; otherwise remember the earliest fallback.
    if (res.start.getTime() - earliest.getTime() <= 7 * 86400000) return { ok: true, col: c, row: r, start: res.start };
    if (!best || res.start < best.start) best = { col: c, row: r, start: res.start };
  }
  return best ? { ok: true, ...best } : { ok: false, reason: lastReason };
}

/** The same calendar day `years` later (Feb 29 becomes Feb 28). */
function shiftYears(d: Date, years: number): Date {
  const out = new Date(d.getFullYear() + years, d.getMonth(), d.getDate());
  return out.getMonth() === d.getMonth() ? out : new Date(d.getFullYear() + years, d.getMonth() + 1, 0);
}

export interface SeasonCopy {
  /** New plantings for the target season (fresh ids, planned only). */
  plantings: BedPlanting[];
  /** Source plantings left out because their squares are taken in the target season, or no longer fit the bed. */
  skipped: number;
  /** Copies that would grow a family where it grew too recently, by family (the usual rotation check). */
  repeats: { family: string; label: string; years: number; n: number }[];
  /** How many of the copies the rotation check would flag. */
  repeatCount: number;
}

/**
 * A bed's plan for one season, redrawn for another: the same crops in the same squares on the same
 * calendar days. Nothing is marked planted, sown or pulled. Perennials are left out (they are still
 * there), as is anything whose squares are already taken in the target season. `nextId` makes the ids.
 */
export function copySeasonPlan(bed: Bed, site: Site, from: number, to: number, nextId: () => string): SeasonCopy {
  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  const out: BedPlanting[] = [];
  let skipped = 0;
  if (from === to) return { plantings: out, skipped, repeats: [], repeatCount: 0 };
  const taken = bed.plantings.filter((p) => PLANT_BY_ID[p.plantId]).map((p) => ({ cells: cellsOf(p), iv: plantingInterval(p, site) }));
  const source = bed.plantings
    .filter((p) => p.season === from && PLANT_BY_ID[p.plantId] && !PLANT_BY_ID[p.plantId].perennial)
    .sort((a, b) => plantingStart(a, site).getTime() - plantingStart(b, site).getTime());
  for (const p of source) {
    const plant = PLANT_BY_ID[p.plantId];
    if (p.col < 0 || p.row < 0 || p.col + plant.span > w || p.row + plant.span > h) {
      skipped++;
      continue;
    }
    // The plan's date, not a late or early actual one.
    const planned = p.plannedOn ? parseIso(p.plannedOn) : plantingStart(p, site);
    const np: BedPlanting = { id: nextId(), plantId: p.plantId, col: p.col, row: p.row, season: to, method: p.method, plannedOn: isoDate(shiftYears(planned, to - from)) };
    if (p.bought) np.bought = true;
    if (p.count != null) np.count = p.count;
    const iv = plantingInterval(np, site);
    const cells = cellsOf(np);
    if (taken.some((t) => sharesCell(t.cells, cells) && overlaps(iv, t.iv))) {
      skipped++;
      continue;
    }
    taken.push({ cells, iv });
    out.push(np);
  }
  const ids = new Set(out.map((p) => p.id));
  const byFamily = new Map<string, number>();
  let repeatCount = 0;
  for (const issue of rotationIssues({ ...bed, plantings: [...bed.plantings, ...out] }, site, to)) {
    if (issue.level !== 'warn' || !ids.has(issue.plantingId)) continue;
    const family = PLANT_BY_ID[out.find((p) => p.id === issue.plantingId)!.plantId].family;
    byFamily.set(family, (byFamily.get(family) ?? 0) + 1);
    repeatCount++;
  }
  const repeats = [...byFamily].map(([family, n]) => ({ family, label: familyName(family), years: ROTATION_YEARS[family] ?? 0, n })).sort((a, b) => b.n - a.n);
  return { plantings: out, skipped, repeats, repeatCount };
}
