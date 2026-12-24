// "Done / Snooze / Not this year" on Today items. The marks live in the garden (Garden.agendaMarks),
// keyed by the agenda item's id, so the phone, the desktop and the daily digest all agree.
//
// Item ids come in two kinds:
//  - dated: end in the day they are about (`task-transplant-<planting>-2027-04-29`, `frost-2026-11-10`).
//    Such an item is one particular job, so Done and Not this year hide it for good; it can't come back.
//  - recurring: the same id every day (`water-<bed>`, `soiltest`, `plant-now`, `harvest-<planting>`).
//    Done hides it for the rest of today (it returns tomorrow if still true); Not this year hides it
//    until January 1; Snooze hides it until the chosen day.
import type { AgendaMark } from '../model/types.ts';
import { addDays, isoDate, parseIso } from '../shared/util.ts';

export type AgendaMarks = Record<string, AgendaMark>;

const DATED = /(\d{4}-\d{2}-\d{2})$/;
const idDate = (id: string) => DATED.exec(id)?.[1];
export const isDatedId = (id: string) => DATED.test(id);

export const SNOOZE_CHOICES: { days: number; label: string }[] = [
  { days: 1, label: 'Tomorrow' },
  { days: 3, label: 'In 3 days' },
  { days: 7, label: 'Next week' },
];

export function makeMark(kind: AgendaMark['kind'], todayIso: string, snoozeDays = 1): AgendaMark {
  if (kind === 'snooze') return { kind, on: todayIso, until: isoDate(addDays(parseIso(todayIso), snoozeDays)) };
  if (kind === 'skip') return { kind, on: todayIso, until: `${parseIso(todayIso).getFullYear() + 1}-01-01` };
  return { kind, on: todayIso };
}

export function isHidden(id: string, mark: AgendaMark | undefined, todayIso: string): boolean {
  if (!mark) return false;
  if (mark.kind === 'snooze') return todayIso < (mark.until ?? mark.on);
  if (isDatedId(id)) return true;
  if (mark.kind === 'done') return mark.on === todayIso;
  return todayIso < (mark.until ?? mark.on);
}

/** The items the user hasn't dealt with. */
export function applyMarks<T extends { id: string }>(items: T[], marks: AgendaMarks | undefined, todayIso: string): T[] {
  if (!marks) return items;
  return items.filter((i) => !isHidden(i.id, marks[i.id], todayIso));
}

/** Marks that can no longer hide anything: expired snoozes and yesterday's "done", jobs long past. */
export function pruneMarks(marks: AgendaMarks | undefined, todayIso: string): AgendaMarks | undefined {
  if (!marks) return marks;
  // A dated job stays marked for a month after its day (the agenda stops showing overdue jobs after 21 days).
  const old = isoDate(addDays(parseIso(todayIso), -30));
  const out: AgendaMarks = {};
  for (const [id, m] of Object.entries(marks)) {
    const date = idDate(id);
    let dead: boolean;
    if (m.kind === 'snooze') dead = (m.until ?? m.on) < todayIso;
    else if (date) dead = date < old;
    else if (m.kind === 'done') dead = m.on < todayIso;
    else dead = (m.until ?? m.on) < todayIso;
    if (!dead) out[id] = m;
  }
  return Object.keys(out).length ? out : undefined;
}

/** `marks` with every id in `ids` marked, and the stale ones dropped. */
export function addMarks(marks: AgendaMarks | undefined, ids: string[], mark: AgendaMark, todayIso: string): AgendaMarks {
  const next: AgendaMarks = { ...(pruneMarks(marks, todayIso) ?? {}) };
  for (const id of ids) next[id] = mark;
  return next;
}

/** Take the marks off again (Undo). */
export function removeMarks(marks: AgendaMarks | undefined, ids: string[]): AgendaMarks | undefined {
  if (!marks) return marks;
  const next = { ...marks };
  for (const id of ids) delete next[id];
  return Object.keys(next).length ? next : undefined;
}

/** "Snoozed until Thu, Nov 12" for the toast. */
export function markMessage(mark: AgendaMark, fmt: (iso: string) => string): string {
  if (mark.kind === 'snooze') return `Snoozed until ${fmt(mark.until ?? mark.on)}`;
  if (mark.kind === 'skip') return 'Hidden for this year';
  return 'Marked done';
}
