// The season's task list as an iCalendar (.ics) file, for a phone or desktop calendar (3.6).
// All-day events, one per day × kind of job × bed, listing the crops — the same rows as Plan → Tasks.
import type { Garden } from '../model/types.ts';
import { PLANT_BY_ID } from '../crops/plants.ts';
import { TASK_LABEL, type Task } from './tasks.ts';
import { addDays, fmtDate, isoDate, parseIso } from '../shared/util.ts';

export interface IcsEvent {
  /** Stable for the same job, so importing the file again updates events instead of doubling them. */
  uid: string;
  /** First day, YYYY-MM-DD. */
  date: string;
  /** Last day (inclusive) of a job that spans several. */
  endDate?: string;
  summary: string;
  description?: string;
}

/** Text values: backslash, semicolon and comma are escaped, a line break is "\n" (RFC 5545 §3.3.11). */
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Content lines are at most 75 octets; longer ones continue on lines that start with a space (§3.1). */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    // Continuation lines carry a leading space, which counts towards their 75.
    if (bytes + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const day = (iso: string) => iso.replace(/-/g, '');
const stampOf = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
/** A short, stable id from the job's key (FNV-1a; uniqueness within one garden's season is all it needs). */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/** A complete VCALENDAR with the events as all-day entries that don't block time. */
export function icsCalendar(name: string, events: IcsEvent[], stamp: Date): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jardin//Garden plan//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stampOf(stamp)}`, `DTSTART;VALUE=DATE:${day(e.date)}`,
      // DTEND is the day after the last one.
      `DTEND;VALUE=DATE:${day(isoDate(addDays(parseIso(e.endDate ?? e.date), 1)))}`, `SUMMARY:${esc(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/**
 * Calendar events for the tasks still to do. A harvest is one day — the day its window opens — with the
 * last picking day in the notes, so a six-week harvest doesn't paint six weeks of the calendar.
 */
export function taskEvents(garden: Garden, tasks: Task[]): IcsEvent[] {
  const rows = new Map<string, { date: string; kind: Task['kind']; bedId?: string; endDate?: string; tasks: Task[] }>();
  for (const t of tasks) {
    if (t.done) continue;
    // Seeds for several beds are started (and hardened off) together.
    const seeds = t.kind === 'start-indoors' || t.kind === 'harden-off';
    const k = `${t.date}|${t.endDate ?? ''}|${t.kind}|${seeds ? '*' : (t.bedId ?? '')}`;
    const row = rows.get(k);
    if (row) row.tasks.push(t);
    else rows.set(k, { date: t.date, kind: t.kind, bedId: seeds ? undefined : t.bedId, endDate: t.endDate, tasks: [t] });
  }
  const out: IcsEvent[] = [];
  for (const [k, r] of rows) {
    const bed = garden.beds.find((b) => b.id === r.bedId);
    const crops = r.tasks.map((t) => `${PLANT_BY_ID[t.plantId]?.name ?? t.plantId}${t.plantingIds.length > 1 ? ` ×${t.plantingIds.length}` : ''}`);
    const details = [...new Set(r.tasks.map((t) => t.detail).filter((d): d is string => !!d))];
    const notes = [...(r.kind === 'harvest' && r.endDate ? [`Pick until about ${fmtDate(r.endDate)}.`] : []), ...details];
    out.push({
      uid: `${hash(k)}-${day(r.date)}@jardin`,
      date: r.date,
      summary: `${r.kind === 'harvest' ? 'Harvest begins' : TASK_LABEL[r.kind]}: ${crops.join(', ')}${bed ? ` (${bed.name})` : ''}`,
      description: notes.length ? notes.join('\n') : undefined,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.summary.localeCompare(b.summary));
}
