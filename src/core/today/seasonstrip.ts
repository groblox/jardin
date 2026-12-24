// Today's year-round context: how far off the frost dates are, how much of the next season is planned,
// and the next jobs in the plan when nothing is due soon.
import type { Garden } from '../model/types.ts';
import { PLANT_BY_ID } from '../crops/plants.ts';
import { seasonToShow } from '../planning/occupancy.ts';
import { gardenTasks, TASK_LABEL, type TaskKind } from '../planning/tasks.ts';
import { agendaSeasons } from './today.ts';
import { addDays, daysBetween, isoDate, monthDay, parseIso } from '../shared/util.ts';

export interface FrostMarker {
  kind: 'last' | 'first';
  /** The next time this date comes round (YYYY-MM-DD). */
  date: string;
  days: number;
}

/** Days until the typical last and first frost dates next come round, soonest first. */
export function nextFrosts(site: Garden['site'], todayIso: string): FrostMarker[] {
  const today = parseIso(todayIso);
  const next = (md: string) => {
    let d = monthDay(today.getFullYear(), md);
    if (isoDate(d) < todayIso) d = monthDay(today.getFullYear() + 1, md);
    return d;
  };
  const out: FrostMarker[] = (['last', 'first'] as const).map((kind) => {
    const d = next(kind === 'last' ? site.lastFrost : site.firstFrost);
    return { kind, date: isoDate(d), days: daysBetween(today, d) };
  });
  return out.sort((a, b) => a.days - b.days);
}

export interface PlanCoverage {
  year: number;
  plantings: number;
  bedsPlanned: number;
  beds: number;
  /** The first bed with nothing planned that season, to open for "plan the other five". */
  firstUnplannedBedId?: string;
}

/** How much of the season being planned is drawn up (the season with plantings nearest to now). */
export function planCoverage(garden: Garden, todayIso: string): PlanCoverage | null {
  if (!garden.beds.length) return null;
  const all = garden.beds.flatMap((b) => b.plantings);
  const year = seasonToShow(garden.site, parseIso(todayIso), all);
  const inYear = (b: Garden['beds'][number]) => b.plantings.filter((p) => p.season === year && PLANT_BY_ID[p.plantId]).length;
  return {
    year,
    plantings: garden.beds.reduce((s, b) => s + inYear(b), 0),
    bedsPlanned: garden.beds.filter((b) => inYear(b) > 0).length,
    beds: garden.beds.length,
    firstUnplannedBedId: garden.beds.find((b) => inYear(b) === 0)?.id,
  };
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** 5 → "five" (small counts read better as words in a sentence). */
export const countWord = (n: number) => WORDS[n] ?? String(n);

/** "tomorrow", "in 9 days", "in 9 weeks", "in 4 months". */
export function inWords(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days < 14) return `in ${days} days`;
  if (days < 70) return `in ${Math.round(days / 7)} weeks`;
  const months = Math.round(days / 30.4);
  return `in ${months} month${months === 1 ? '' : 's'}`;
}

export interface PlanStep {
  date: string;
  days: number;
  kind: TaskKind;
  /** "Start indoors: Tomato, Pepper" */
  label: string;
  plantIds: string[];
  count: number;
}

/**
 * The next jobs in the plan beyond the two-week look-ahead, one row per day and kind
 * ("Start indoors: Tomato, Pepper · Jan 12"), for when nothing is due soon.
 */
export function nextInPlan(garden: Garden, todayIso: string, opts: { after?: number; limit?: number } = {}): PlanStep[] {
  const { after = 14, limit = 3 } = opts;
  const today = parseIso(todayIso);
  const from = isoDate(addDays(today, after));
  const seasons = new Set(agendaSeasons(garden, today));
  for (const b of garden.beds) for (const p of b.plantings) if (p.season >= today.getFullYear()) seasons.add(p.season);
  const rows = new Map<string, PlanStep>();
  const seen = new Set<string>();
  for (const y of [...seasons].sort())
    for (const t of gardenTasks(garden, y)) {
      if (t.done || t.date <= from) continue;
      if (t.kind === 'harvest' && PLANT_BY_ID[t.plantId]?.perennial) continue;
      const dedupe = `${t.kind}|${t.bedId}|${t.plantId}|${t.date}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const key = `${t.date}|${t.kind}`;
      let row = rows.get(key);
      if (!row) {
        row = { date: t.date, days: daysBetween(today, parseIso(t.date)), kind: t.kind, label: '', plantIds: [], count: 0 };
        rows.set(key, row);
      }
      if (!row.plantIds.includes(t.plantId)) row.plantIds.push(t.plantId);
      row.count += t.plantingIds.length;
    }
  const out = [...rows.values()].sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind)).slice(0, limit);
  for (const r of out) {
    const names = r.plantIds.map((id) => PLANT_BY_ID[id]?.name ?? id);
    const shown = names.slice(0, 4).join(', ') + (names.length > 4 ? ` +${names.length - 4} more` : '');
    r.label = `${r.kind === 'harvest' ? 'Harvest window opens' : TASK_LABEL[r.kind]}: ${shown}`;
  }
  return out;
}
