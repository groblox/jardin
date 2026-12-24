// Phase 2 ("Today, all year round"): done/snooze/skip marks, season strip, next jobs in the plan,
// sensor freshness, journal defaults, deep links.
import { describe, it, expect } from 'vitest';
import { addMarks, applyMarks, isDatedId, isHidden, makeMark, markMessage, pruneMarks, removeMarks } from '../src/core/today/agendamarks.ts';
import { countWord, inWords, nextFrosts, nextInPlan, planCoverage } from '../src/core/today/seasonstrip.ts';
import { agoWords, freshValues, sensorProblem, STALE_AFTER_HOURS } from '../src/core/water/sensors.ts';
import { defaultJournalKind, somethingToHarvest } from '../src/core/planning/journal.ts';
import { agendaTarget, appLink, buildHash, notificationTarget, parseHash } from '../src/core/model/links.ts';
import { agendaDigest, agendaRiskItems, type AgendaItem } from '../src/core/today/today.ts';
import { plantNow } from '../src/core/planning/schedule.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import type { BedPlanting, Garden } from '../src/core/model/types.ts';

const TODAY = '2026-11-09';
const base = sampleGarden(new Date(2026, 10, 9));
const site = { ...base.site, lastFrost: '03-16', firstFrost: '11-23' };

const planting = (id: string, plantId: string, season: number, extra: Partial<BedPlanting> = {}): BedPlanting => ({
  id, plantId, col: 0, row: 0, method: 'transplant', season, ...extra,
});
const garden = (beds: Garden['beds'], extra: Partial<Garden> = {}): Garden => ({ ...base, site, beds, journal: [], ...extra });

describe('done / snooze / not this year', () => {
  const dated = 'task-transplant-p1-2027-04-29';
  const recurring = 'water-b1';

  it('tells dated ids (one particular job) from recurring ones', () => {
    expect(isDatedId(dated)).toBe(true);
    expect(isDatedId('frost-2026-11-10')).toBe(true);
    expect(isDatedId(recurring)).toBe(false);
    expect(isDatedId('soiltest')).toBe(false);
  });

  it('Done hides a recurring item for today only, and a dated job for good', () => {
    const done = makeMark('done', TODAY);
    expect(isHidden(recurring, done, TODAY)).toBe(true);
    expect(isHidden(recurring, done, '2026-11-10')).toBe(false); // still true tomorrow → comes back
    expect(isHidden(dated, done, '2027-04-20')).toBe(true);
  });

  it('Snooze hides until the chosen day, for either kind of id', () => {
    const m = makeMark('snooze', TODAY, 3);
    expect(m.until).toBe('2026-11-12');
    for (const id of [recurring, dated]) {
      expect(isHidden(id, m, TODAY)).toBe(true);
      expect(isHidden(id, m, '2026-11-11')).toBe(true);
      expect(isHidden(id, m, '2026-11-12')).toBe(false);
    }
  });

  it('Not this year hides a recurring item until January 1, and a dated job for good', () => {
    const m = makeMark('skip', TODAY);
    expect(m.until).toBe('2027-01-01');
    expect(isHidden('soiltest', m, '2026-12-31')).toBe(true);
    expect(isHidden('soiltest', m, '2027-01-01')).toBe(false);
    // A job in the 2027 plan, skipped in November 2026, must stay skipped when its day comes.
    expect(isHidden(dated, m, '2027-04-29')).toBe(true);
  });

  it('filters a list, leaving unmarked items alone', () => {
    const items = [{ id: recurring }, { id: dated }, { id: 'soiltest' }];
    const marks = addMarks(undefined, [recurring], makeMark('done', TODAY), TODAY);
    expect(applyMarks(items, marks, TODAY).map((i) => i.id)).toEqual([dated, 'soiltest']);
    expect(applyMarks(items, undefined, TODAY)).toBe(items);
  });

  it('prunes what can no longer hide anything, keeps what still does, and can undo', () => {
    const marks = {
      'water-old': makeMark('done', '2026-11-01'), // yesterday's done: expired
      'soil-b': makeMark('snooze', '2026-11-01', 3), // snooze ended 11-04
      'risk-x': makeMark('snooze', TODAY, 7), // still running
      soiltest: makeMark('skip', '2026-03-01'), // until 2026-01-01?? → makeMark gives 2027-01-01, still running
      'task-prep-p1-2026-08-01': makeMark('done', '2026-08-01'), // dated job > 30 days past
      [dated]: makeMark('skip', TODAY), // future dated job: keep
    };
    const kept = pruneMarks(marks, TODAY)!;
    expect(Object.keys(kept).sort()).toEqual([dated, 'risk-x', 'soiltest'].sort());
    expect(pruneMarks({ a: makeMark('done', '2026-01-01') }, TODAY)).toBeUndefined();
    const after = addMarks(kept, ['water-b2'], makeMark('done', TODAY), TODAY);
    expect(Object.keys(after)).toContain('water-b2');
    expect(removeMarks(after, ['water-b2', 'risk-x', dated, 'soiltest'])).toBeUndefined();
  });

  it('says what happened', () => {
    const f = (iso: string) => iso;
    expect(markMessage(makeMark('done', TODAY), f)).toBe('Marked done');
    expect(markMessage(makeMark('snooze', TODAY, 3), f)).toBe('Snoozed until 2026-11-12');
    expect(markMessage(makeMark('skip', TODAY), f)).toMatch(/year/);
  });
});

describe('season strip', () => {
  it('counts days to the next last and first frost, soonest first', () => {
    const f = nextFrosts(site, TODAY);
    expect(f.map((x) => [x.kind, x.date, x.days])).toEqual([
      ['first', '2026-11-23', 14],
      ['last', '2027-03-16', 127],
    ]);
    // On the day itself it is "0 days", not a year away.
    expect(nextFrosts(site, '2026-11-23')[0]).toMatchObject({ kind: 'first', date: '2026-11-23', days: 0 });
    // In midwinter the last frost comes first.
    expect(nextFrosts(site, '2027-01-10').map((x) => x.kind)).toEqual(['last', 'first']);
  });

  it('reports how much of the season being planned is drawn up', () => {
    const g = garden([
      newBed({ id: 'b1', name: 'Bed 1', plantings: [planting('p1', 'tomato', 2027), planting('p2', 'pepper', 2027)] }),
      newBed({ id: 'b2', name: 'Bed 2' }),
      newBed({ id: 'b3', name: 'Bed 3' }),
    ]);
    // November 2026 with nothing planned for this year: the plan being drawn up is 2027's.
    expect(planCoverage(g, TODAY)).toEqual({ year: 2027, plantings: 2, bedsPlanned: 1, beds: 3, firstUnplannedBedId: 'b2' });
    // A season that still has plantings in it is the one shown, until its frost date passes.
    const both = garden([
      newBed({ id: 'b1', name: 'Bed 1', plantings: [planting('p1', 'tomato', 2027)] }),
      newBed({ id: 'b3', name: 'Bed 3', plantings: [planting('p3', 'lettuce', 2026, { method: 'direct' })] }),
    ]);
    expect(planCoverage(both, TODAY)).toEqual({ year: 2026, plantings: 1, bedsPlanned: 1, beds: 2, firstUnplannedBedId: 'b1' });
    expect(planCoverage(both, '2026-12-01')).toEqual({ year: 2027, plantings: 1, bedsPlanned: 1, beds: 2, firstUnplannedBedId: 'b3' });
    expect(planCoverage(garden([]), TODAY)).toBeNull();
  });

  it('writes small counts as words', () => {
    expect([0, 1, 5, 10, 11, 24].map(countWord)).toEqual(['no', 'one', 'five', 'ten', '11', '24']);
  });

  it('puts a countdown in words', () => {
    expect([0, 1, 9, 13, 14, 62, 69, 70, 130, 400].map(inWords)).toEqual([
      'today', 'tomorrow', 'in 9 days', 'in 13 days', 'in 2 weeks', 'in 9 weeks', 'in 10 weeks', 'in 2 months', 'in 4 months', 'in 13 months',
    ]);
    expect(inWords(30.4 * 1)).toMatch(/weeks/);
  });

  it('lists the next jobs beyond the two-week look-ahead, one row per day and kind', () => {
    const g = garden([
      newBed({ id: 'b1', name: 'Bed 1', plantings: [
        planting('p1', 'tomato', 2027, { plannedOn: '2027-05-01' }),
        planting('p2', 'pepper', 2027, { plannedOn: '2027-05-01' }),
      ] }),
    ]);
    const steps = nextInPlan(g, TODAY);
    expect(steps).toHaveLength(3);
    // Soonest first, all after 14 days from today, and the seed-starting rows name their crops.
    expect(steps.every((s) => s.date > '2026-11-23')).toBe(true);
    expect([...steps].sort((a, b) => a.date.localeCompare(b.date))).toEqual(steps);
    expect(steps[0].kind).toBe('start-indoors');
    expect(steps[0].label).toMatch(/^Start indoors: /);
    expect(steps[0].days).toBeGreaterThan(14);
    // Tomato and pepper start at different times (9 vs 12 weeks), so they are separate rows, each with its crop.
    expect(steps.map((s) => s.label).join('|')).toMatch(/Tomato/);
    expect(steps.map((s) => s.label).join('|')).toMatch(/Pepper/);
    // Nothing planned → nothing to list.
    expect(nextInPlan(garden([newBed({ id: 'b1' })]), TODAY)).toEqual([]);
    // Jobs already done are not "next".
    const done = garden([newBed({ id: 'b1', plantings: [planting('p1', 'tomato', 2027, { plannedOn: '2027-05-01', plantedOn: '2027-05-01' })] })]);
    expect(nextInPlan(done, TODAY, { limit: 10 }).some((s) => s.kind === 'start-indoors')).toBe(false);
  });

  it('merges crops that share a day and a kind, and caps the names', () => {
    const many = ['lettuce', 'spinach', 'kale', 'radish', 'carrot', 'beet'].map((id, i) => planting(`q${i}`, id, 2027, { plannedOn: '2027-04-01', method: 'direct' }));
    const steps = nextInPlan(garden([newBed({ id: 'b1', plantings: many })]), TODAY, { limit: 20 });
    const sow = steps.filter((s) => s.kind === 'direct-sow' && s.date === '2027-04-01');
    expect(sow).toHaveLength(1);
    expect(sow[0].count).toBe(6);
    expect(sow[0].label).toMatch(/\+2 more$/);
  });
});

describe('sensor freshness', () => {
  const now = Date.parse('2026-11-09T20:00:00Z');
  const hoursAgo = (h: number) => new Date(now - h * 3600000).toISOString();

  it('a recent number is fine', () => {
    expect(sensorProblem({ value: 41, reportedAt: hoursAgo(0.5) }, now)).toBeNull();
    expect(sensorProblem({ value: 41 }, now)).toBeNull(); // no timestamp: can't say, so don't cry wolf
  });

  it('flags an entity Home Assistant does not have', () => {
    expect(sensorProblem(undefined, now)).toEqual({ kind: 'missing' });
  });

  it('an unavailable sensor says since when', () => {
    expect(sensorProblem({ value: null, changedAt: hoursAgo(5), reportedAt: hoursAgo(1) }, now)).toEqual({ kind: 'unavailable', since: hoursAgo(5) });
    expect(sensorProblem({ value: null }, now)).toEqual({ kind: 'unavailable', since: undefined });
  });

  it('flags a reading that has not been refreshed for a few hours', () => {
    expect(sensorProblem({ value: 41, reportedAt: hoursAgo(STALE_AFTER_HOURS - 0.1) }, now)).toBeNull();
    const p = sensorProblem({ value: 41, reportedAt: hoursAgo(9) }, now);
    expect(p).toMatchObject({ kind: 'stale', since: hoursAgo(9) });
    expect((p as { hours: number }).hours).toBeCloseTo(9);
  });

  it('a stale reading is not acted on, a fresh one is', () => {
    const v = freshValues({ a: { value: 12, reportedAt: hoursAgo(30) }, b: { value: 12, reportedAt: hoursAgo(1) }, c: { value: null } }, now);
    expect(v).toEqual({ a: null, b: 12, c: null });
  });

  it('says how long ago', () => {
    expect([0.3, 1, 9, 47, 72].map(agoWords)).toEqual(['under an hour', '1 hour', '9 hours', '47 hours', '3 days']);
  });
});

describe('journal defaults', () => {
  const growing = garden([newBed({ id: 'b', plantings: [planting('p1', 'lettuce', 2026, { plantedOn: '2026-10-01', method: 'direct' })] })]);
  const nothing = garden([newBed({ id: 'b', plantings: [planting('p1', 'tomato', 2027)] })]);

  it('knows whether anything can be picked', () => {
    expect(somethingToHarvest(growing, TODAY)).toBe(true);
    expect(somethingToHarvest(nothing, TODAY)).toBe(false);
    expect(somethingToHarvest(garden([newBed({ id: 'b', plantings: [planting('p1', 'lettuce', 2026, { plantedOn: '2026-10-01', removedOn: '2026-10-20', method: 'direct' })] })]), TODAY)).toBe(false);
  });

  it('starts as a note when nothing is growing, a harvest when something is', () => {
    expect(defaultJournalKind(nothing, TODAY)).toBe('note');
    expect(defaultJournalKind(growing, TODAY)).toBe('harvest');
  });

  it('remembers the last type used, but never offers a harvest to the quick note', () => {
    expect(defaultJournalKind(nothing, TODAY, 'pest')).toBe('pest');
    expect(defaultJournalKind(nothing, TODAY, 'harvest')).toBe('harvest');
    expect(defaultJournalKind(growing, TODAY, 'harvest', false)).toBe('note');
    expect(defaultJournalKind(growing, TODAY, 'nonsense')).toBe('harvest');
    expect(defaultJournalKind(growing, TODAY, null, false)).toBe('note');
  });
});

describe('deep links', () => {
  it('round-trips a target through the address', () => {
    for (const t of [{ tab: 'today' }, { tab: 'water', bed: 'b 1' }, { tab: 'beds', bed: 'b1', season: 2027 }, { tab: 'plan', season: 2027 }] as const) {
      expect(parseHash(buildHash(t))).toEqual(t);
    }
    expect(buildHash({ tab: 'water', bed: 'b1', season: 2027 })).toBe('#/water?bed=b1'); // water has no season
    expect(buildHash({ tab: 'journal', bed: 'b1' })).toBe('#/journal');
  });

  it('ignores addresses that are not ours', () => {
    expect(parseHash('')).toBeNull();
    expect(parseHash('#')).toBeNull();
    expect(parseHash('#/nowhere')).toBeNull();
    expect(parseHash('#section-2')).toBeNull();
    expect(parseHash('#/beds?season=abc')).toEqual({ tab: 'beds' });
    expect(parseHash('#/beds?season=99999')).toEqual({ tab: 'beds' });
    expect(parseHash('#/today?bed=b1')).toEqual({ tab: 'today' });
  });

  it('builds a full link from the address typed in Settings', () => {
    const t = { tab: 'water', bed: 'b1' } as const;
    expect(appLink('http://garden.example:8787', t)).toBe('http://garden.example:8787/#/water?bed=b1');
    expect(appLink('http://garden.example:8787/', t)).toBe('http://garden.example:8787/#/water?bed=b1');
    expect(appLink(' https://ha.example.com/api/hassio_ingress/abc/ ', t)).toBe('https://ha.example.com/api/hassio_ingress/abc/#/water?bed=b1');
    expect(appLink('http://x:1/#/old', { tab: 'today' })).toBe('http://x:1/#/today');
    expect(appLink('', t)).toBeUndefined();
    expect(appLink(undefined, t)).toBeUndefined();
    expect(appLink('garden.example', t)).toBeUndefined();
    expect(appLink('javascript:alert(1)', t)).toBeUndefined();
  });

  const g = garden([newBed({ id: 'b1', name: 'Bed 1', plantings: [planting('p1', 'tomato', 2027)] })]);
  it('sends each kind of agenda item to the page that deals with it', () => {
    expect(agendaTarget({ category: 'water', bedId: 'b1' }, g)).toEqual({ tab: 'water', bed: 'b1' });
    expect(agendaTarget({ category: 'task', bedId: 'b1', plantingIds: ['p1'] }, g)).toEqual({ tab: 'beds', bed: 'b1', season: 2027 });
    expect(agendaTarget({ category: 'harvest', bedId: 'b1', plantingIds: ['nope'] }, g)).toEqual({ tab: 'beds', bed: 'b1' });
    expect(agendaTarget({ category: 'disease' }, g)).toEqual({ tab: 'health' });
    expect(agendaTarget({ category: 'frost' }, g)).toEqual({ tab: 'forecast' });
    expect(agendaTarget({ category: 'soil' }, g)).toEqual({ tab: 'beds' });
    expect(agendaTarget({ category: 'task' }, g)).toEqual({ tab: 'plan' });
  });

  it('a notification about one thing opens it; about several opens Today', () => {
    const one = [{ category: 'water', bedId: 'b1' }];
    expect(notificationTarget(one, g)).toEqual({ tab: 'water', bed: 'b1' });
    expect(notificationTarget([...one, { category: 'frost' }], g)).toEqual({ tab: 'today' });
    expect(notificationTarget([], g)).toEqual({ tab: 'today' });
  });
});

describe('digest', () => {
  const item = (id: string, priority: AgendaItem['priority']): AgendaItem => ({ id, priority, category: 'task', icon: '•', title: id });
  it('says which items it listed, so a link can be chosen from them', () => {
    const d = agendaDigest([item('a', 0), item('b', 2), item('c', 3)]);
    expect(d.shown.map((i) => i.id)).toEqual(['a', 'b']);
    expect(d.title).toMatch(/1 thing needs you today/);
    expect(agendaDigest([item('a', 0), item('b', 1)]).title).toMatch(/2 things need you today/);
    expect(agendaDigest([]).shown).toEqual([]);
  });

  it('extracts pest and disease risk items for the Health/More indicator and honours agendaMarks', () => {
    const g = garden([newBed({ id: 'b1', plantings: [planting('p1', 'tomato', 2026, { plantedOn: '2026-05-01' })] })]);
    const n = 48;
    const hourly = {
      time: Array.from({ length: n }, (_, h) => `2026-07-${h < 24 ? '10' : '11'}T${String(h % 24).padStart(2, '0')}:00`),
      tempC: Array(n).fill(22),
      rh: Array(n).fill(95),
      precipMm: Array(n).fill(0.5),
    };
    const wx = { lat: site.lat, lon: site.lon, timezone: 'America/New_York', utcOffsetSeconds: -14400, today: '2026-07-11', daily: [], hourly, fetchedAt: '' };
    const risks = agendaRiskItems(g, wx);
    expect(risks.length).toBeGreaterThan(0);
    expect(risks.every((r) => r.id.startsWith('risk-'))).toBe(true);
    const marks = addMarks(undefined, risks.map((r) => r.id), makeMark('done', '2026-07-11'), '2026-07-11');
    expect(applyMarks(risks, marks, '2026-07-11')).toEqual([]);
  });

  it('scopes plantNow to a single season year for PlanView', () => {
    expect(plantNow(site, new Date(2026, 10, 10), 2027)).toEqual([]);
    expect(plantNow(site, new Date(2027, 3, 1), 2027).length).toBeGreaterThan(0);
    expect(plantNow(site, new Date(2027, 3, 1), 2026)).toEqual([]);
  });
});
