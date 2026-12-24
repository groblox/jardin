// The date range of Plan's season timeline (3.4).
import type { Season } from './schedule.ts';
import { addDays } from '../shared/util.ts';

/** How far outside the usual season the chart may stretch: midwinter seed starting, and garlic lifted next summer. */
const MAX_BEFORE_LAST_FROST = 200;
const MAX_AFTER_FIRST_FROST = 240;

const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1, 12);
const nextMonthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 1, 12);

/**
 * From 12 weeks before the last frost to 45 days after the first, as before — widened by whole months to
 * take in every bar that starts earlier or ends later, within limits. `end: null` is a bar with no end
 * worth showing (a perennial), which never widens the chart.
 */
export function ganttRange(season: Season, bars: { start: Date; end: Date | null }[]): { start: Date; end: Date } {
  let start = addDays(season.lastFrost, -84);
  let end = addDays(season.firstFrost, 45);
  const lo = addDays(season.lastFrost, -MAX_BEFORE_LAST_FROST);
  const hi = addDays(season.firstFrost, MAX_AFTER_FIRST_FROST);
  let first = start;
  let last = end;
  for (const b of bars) {
    if (b.start < first) first = b.start;
    if (b.end && b.end > last) last = b.end;
  }
  if (first < start) start = monthStart(first < lo ? lo : first);
  if (last > end) end = nextMonthStart(last > hi ? hi : last);
  return { start, end };
}
