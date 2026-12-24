// Wave 4: the timeline's date range (3.4), the task list as a calendar file (3.6), and map label layout (4.1).
import { describe, it, expect } from 'vitest';
import { ganttRange } from '../src/core/planning/timeline.ts';
import { icsCalendar, taskEvents } from '../src/core/planning/ics.ts';
import { placeLabels } from '../src/core/site/labels.ts';
import { gardenTasks } from '../src/core/planning/tasks.ts';
import { seasonFor } from '../src/core/planning/schedule.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { addDays, isoDate } from '../src/core/shared/util.ts';
import type { BedPlanting, Garden } from '../src/core/model/types.ts';

const base = sampleGarden(new Date(2026, 10, 9));
const site = { ...base.site, lastFrost: '03-16', firstFrost: '11-23' };
const season = seasonFor(site, 2027);
const pl = (id: string, plantId: string, col: number, row: number, over: Partial<BedPlanting> = {}): BedPlanting => ({ id, plantId, col, row, season: 2027, method: 'direct', plannedOn: '2027-04-01', ...over });

describe('ganttRange', () => {
  const usual = { start: addDays(season.lastFrost, -84), end: addDays(season.firstFrost, 45) };
  it('is the usual season when the plan sits inside it', () => {
    expect(ganttRange(season, [])).toEqual(usual);
    expect(ganttRange(season, [{ start: new Date(2027, 3, 1), end: new Date(2027, 6, 1) }])).toEqual(usual);
  });
  it('stretches by whole months to early seed starting and late harvests', () => {
    const r = ganttRange(season, [{ start: new Date(2026, 10, 20), end: new Date(2027, 5, 1) }, { start: new Date(2027, 9, 1), end: new Date(2028, 1, 10) }]);
    expect(isoDate(r.start)).toBe('2026-11-01');
    expect(isoDate(r.end)).toBe('2028-03-01');
  });
  it('a perennial never widens it, and nothing stretches it without limit', () => {
    expect(ganttRange(season, [{ start: new Date(2027, 3, 1), end: null }])).toEqual(usual);
    const r = ganttRange(season, [{ start: new Date(2020, 0, 1), end: new Date(2040, 0, 1) }]);
    expect(r.start >= addDays(season.lastFrost, -231)).toBe(true);
    expect(r.end <= addDays(season.firstFrost, 271)).toBe(true);
  });
});

describe('calendar export', () => {
  const garden: Garden = {
    ...base, site,
    beds: [newBed({ name: 'Bed; one, two', widthFt: 4, lengthFt: 8, plantings: [
      pl('a', 'carrot', 0, 0), pl('b', 'carrot', 1, 0), pl('c', 'beet', 2, 0),
      pl('t', 'tomato', 0, 2, { method: 'transplant', plannedOn: '2027-04-10' }),
      pl('done', 'radish', 3, 0, { plannedOn: '2027-03-01', plantedOn: '2027-03-01', removedOn: '2027-04-20' }),
    ] })],
    journal: [],
  };
  const events = taskEvents(garden, gardenTasks(garden, 2027));

  it('one event per day, job and bed, listing the crops; finished jobs left out', () => {
    const sow = events.filter((e) => e.date === '2027-04-01' && e.summary.startsWith('Sow:'));
    expect(sow).toHaveLength(1);
    // Crops in the task list's own order (by name).
    expect(sow[0].summary).toBe('Sow: Beet, Carrot ×2 (Bed; one, two)');
    expect(events.some((e) => /Radish/.test(e.summary))).toBe(false);
    expect(new Set(events.map((e) => e.uid)).size).toBe(events.length);
    expect([...events].sort((a, b) => a.date.localeCompare(b.date))).toEqual(events);
  });
  it('seed starting has no bed; a harvest is the day its window opens', () => {
    const start = events.find((e) => e.summary.startsWith('Start indoors:'))!;
    expect(start.summary).toBe('Start indoors: Tomato');
    expect(start.date < '2027-04-10').toBe(true);
    const harvest = events.find((e) => e.summary.startsWith('Harvest begins: Tomato'))!;
    expect(harvest.endDate).toBeUndefined();
    expect(harvest.description).toMatch(/^Pick until about /);
  });
  it('the same job gets the same id every time', () => {
    expect(taskEvents(garden, gardenTasks(garden, 2027)).map((e) => e.uid)).toEqual(events.map((e) => e.uid));
  });

  it('writes a valid calendar: CRLF, escaped text, all-day dates, folded lines', () => {
    const ics = icsCalendar('My, garden; 2027', [
      { uid: 'x1@jardin', date: '2027-04-01', summary: 'Sow: Carrot ×2, Beet (Bed; one, two)', description: 'Line one\nLine two' },
      { uid: 'x2@jardin', date: '2027-12-30', endDate: '2027-12-31', summary: 'Long '.repeat(30).trim() },
    ], new Date(Date.UTC(2026, 10, 16, 8, 5, 9)));
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(ics).toContain('X-WR-CALNAME:My\\, garden\\; 2027\r\n');
    expect(ics).toContain('DTSTAMP:20261116T080509Z\r\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270401\r\nDTEND;VALUE=DATE:20270402\r\n');
    // The end date is the day after the last day, across a year boundary too.
    expect(ics).toContain('DTSTART;VALUE=DATE:20271230\r\nDTEND;VALUE=DATE:20280101\r\n');
    expect(ics).toContain('SUMMARY:Sow: Carrot ×2\\, Beet (Bed\\; one\\, two)\r\n');
    expect(ics).toContain('DESCRIPTION:Line one\\nLine two\r\n');
    const enc = new TextEncoder();
    for (const line of ics.split('\r\n')) expect(enc.encode(line).length).toBeLessThanOrEqual(75);
    // Unfolding gives the long summary back.
    expect(ics.replace(/\r\n /g, '')).toContain(`SUMMARY:${'Long '.repeat(30).trim()}\r\n`);
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(2);
  });
});

describe('placeLabels (Site map names, 4.1)', () => {
  const view = { x0: 0, y0: 0, x1: 100, y1: 100 };
  const req = (item: string, spots: [number, number][], priority = 1, required = false) => ({ item, w: 20, h: 6, spots, priority, required });
  const overlap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < 20 && Math.abs(a.y - b.y) < 6;

  it('keeps the first spot when nothing is in the way', () => {
    expect(placeLabels([req('a', [[50, 50], [50, 70]])], view, 1)).toEqual([{ item: 'a', x: 50, y: 50 }]);
  });
  it('two beds side by side: the second name moves to its next spot', () => {
    const out = placeLabels([req('orig 2', [[40, 30], [40, 50]], 2, true), req('orig 3', [[48, 30], [48, 50]], 2, true)], view, 1);
    expect(out).toEqual([{ item: 'orig 2', x: 40, y: 30 }, { item: 'orig 3', x: 48, y: 50 }]);
  });
  it('a required label with every spot taken steps a line away; an optional one is dropped', () => {
    const taken = req('first', [[50, 50]], 3, true);
    const out = placeLabels([taken, req('needed', [[52, 50]], 2, true), req('extra', [[51, 50]], 1)], view, 1);
    expect(out.map((l) => l.item)).toEqual(['first', 'needed']);
    expect(overlap(out[0], out[1])).toBe(false);
    expect(Math.abs(out[1].y - 50)).toBe(7); // one line (height + gap) off
  });
  it('more important labels are placed first, whatever order they come in', () => {
    const out = placeLabels([req('tree', [[50, 50]], 0), req('bed', [[50, 50]], 2, true)], view, 1);
    expect(out).toEqual([{ item: 'bed', x: 50, y: 50 }]);
  });
  it('a name at the edge is slid inside the map; one wholly off screen is left out', () => {
    const out = placeLabels([req('edge', [[97, 2]], 1), req('gone', [[150, 50]], 2, true)], view, 1);
    expect(out).toEqual([{ item: 'edge', x: 89, y: 4 }]);
  });
  it('never puts two labels on top of each other unless a required one has nowhere to go', () => {
    const many = Array.from({ length: 12 }, (_, i) => req(`b${i}`, [[50 + (i % 3), 50 + (i % 2)], [50, 60 + i]], 2, true));
    const out = placeLabels(many, view, 1);
    expect(out).toHaveLength(12);
    let clashes = 0;
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) if (overlap(out[i], out[j])) clashes++;
    expect(clashes).toBe(0);
  });
});
