import { describe, it, expect } from 'vitest';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { withFrostDates } from '../src/core/gardenfile/location.ts';
import { getPlant } from '../src/core/crops/plants.ts';
import { cellsFor, howOf, plantOutCheck, plantingHow, seedlingWeeks, seedStartRows, sowIndoorsDate, startsIndoors } from '../src/core/planning/seedstart.ts';
import { gardenTasks } from '../src/core/planning/tasks.ts';
import { buildAgenda } from '../src/core/today/today.ts';
import { plantingWindows, scheduleSlot } from '../src/core/planning/slots.ts';
import { seasonFor } from '../src/core/planning/schedule.ts';
import { bedWarnings, warningLines } from '../src/core/planning/bed.ts';
import type { BedPlanting, DailyWeather, Garden, WeatherBundle } from '../src/core/model/types.ts';
import { addDays, isoDate, parseIso } from '../src/core/shared/util.ts';

const tomato = (id: string, extra: Partial<BedPlanting> = {}): BedPlanting => ({ id, plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 2027, plannedOn: '2027-04-29', ...extra });

function gardenWith(...beds: BedPlanting[][]): Garden {
  const g = sampleGarden(new Date(2026, 10, 6));
  g.site = { ...g.site, lastFrost: '04-15', firstFrost: '10-25' };
  g.beds = beds.map((plantings, i) => newBed({ id: `b${i + 1}`, name: `Bed ${i + 1}`, widthFt: 4, lengthFt: 4, plantings, soilTests: [{ date: '2026-09-01', ph: 6.5 }] }));
  g.journal = [];
  return g;
}

function weather(today: string, lows: number[]): WeatherBundle {
  const daily: DailyWeather[] = lows.map((lo, i) => ({ date: isoDate(addDays(parseIso(today), i)), tMaxC: lo + 12, tMinC: lo, precipMm: 0, et0Mm: 3, forecast: i > 0 }));
  return { lat: 40, lon: -75, timezone: 'America/New_York', utcOffsetSeconds: 0, today, daily, fetchedAt: new Date().toISOString() };
}

const agenda = (g: Garden, w: WeatherBundle) => buildAgenda({ garden: g, weather: w, events: [], readings: {} });

describe('seed starting', () => {
  it('counts the seedling age back from plant-out day', () => {
    expect(seedlingWeeks(getPlant('tomato'))).toBe(9); // start 7 weeks before last frost, out 2 weeks after
    expect(seedlingWeeks(getPlant('pepper'))).toBe(12);
    expect(seedlingWeeks(getPlant('broccoli'))).toBe(5); // goes out before last frost
    expect(isoDate(sowIndoorsDate(getPlant('tomato'), parseIso('2027-04-29')))).toBe('2027-02-25');
    expect(cellsFor(4)).toBe(5);
    expect(cellsFor(1)).toBe(2);
  });

  it('knows which plantings you raise from seed indoors', () => {
    expect(startsIndoors(tomato('a'))).toBe(true);
    expect(startsIndoors(tomato('a', { bought: true }))).toBe(false);
    expect(startsIndoors({ ...tomato('a'), plantId: 'bean', method: 'direct' })).toBe(false);
    expect(startsIndoors({ ...tomato('a'), plantId: 'strawberry' })).toBe(false); // crowns, not seed
    expect(plantingHow(getPlant('tomato'))).toEqual({ method: 'transplant' });
    expect(plantingHow(getPlant('tomato'), 'direct')).toEqual({ method: 'transplant' }); // can't be sown in the bed
    expect(plantingHow(getPlant('basil'), 'bought')).toEqual({ method: 'transplant', bought: true });
    expect(plantingHow(getPlant('potato'))).toEqual({ method: 'direct' });
    expect(plantingHow(getPlant('strawberry'))).toEqual({ method: 'transplant', bought: true });
    expect(howOf({ ...tomato('a'), plantId: 'strawberry' }, getPlant('strawberry'))).toBe('bought');
  });

  it('lists what to start indoors, merged across beds, with a status that follows the calendar', () => {
    const g = gardenWith([tomato('a')], [tomato('b', { col: 1 })]);
    const at = (d: string) => seedStartRows(g, 2027, parseIso(d));
    const [r] = at('2026-11-06');
    expect(r.plantingIds).toEqual(['a', 'b']);
    expect(r.plants).toBe(2);
    expect(r.cells).toBe(3);
    expect(isoDate(r.sow)).toBe('2027-02-25');
    expect(isoDate(r.hardenOff)).toBe('2027-04-22');
    expect(r.potUp && isoDate(r.potUp)).toBe('2027-03-18');
    expect(r.status).toBe('upcoming');
    expect(at('2027-02-24')[0].status).toBe('due');
    expect(at('2027-03-10')[0].status).toBe('late');
    g.beds[0].plantings[0].sownIndoorsOn = '2027-02-26';
    expect(at('2027-03-10')[0].status).toBe('sown');
    g.beds.forEach((b) => (b.plantings[0].plantedOn = '2027-04-29'));
    expect(at('2027-05-01')[0].status).toBe('planted');
    // Bought plants have nothing to start.
    expect(seedStartRows(gardenWith([tomato('c', { bought: true })]), 2027, parseIso('2027-02-25'))).toEqual([]);
  });

  it('makes seed tasks that finish when the seeds are sown', () => {
    const g = gardenWith([tomato('a')], [tomato('b', { col: 1 })]);
    const seeds = gardenTasks(g, 2027).filter((t) => t.kind === 'start-indoors');
    expect(seeds).toHaveLength(1);
    expect(seeds[0].plantingIds).toEqual(['a', 'b']);
    expect(seeds[0].date).toBe('2027-02-25');
    expect(seeds[0].detail).toMatch(/70–85°F/);
    g.beds[0].plantings[0].sownIndoorsOn = '2027-02-25';
    g.beds[1].plantings[0].sownIndoorsOn = '2027-02-25';
    expect(gardenTasks(g, 2027).find((t) => t.kind === 'start-indoors')?.done).toBe(true);
    expect(gardenTasks(gardenWith([tomato('c', { bought: true })]), 2027).some((t) => t.kind === 'start-indoors' || t.kind === 'harden-off')).toBe(false);
  });

  it('puts seed starting on Today a week ahead with a "sown" action', () => {
    const g = gardenWith([tomato('a')]);
    const items = agenda(g, weather('2027-02-20', [5, 5, 5, 5, 5, 5, 5, 5]));
    const it = items.find((i) => i.id.startsWith('task-start-indoors'));
    expect(it?.title).toMatch(/Start Tomato seeds indoors: sow 2 cells for 1 plant/);
    expect(it?.action).toEqual({ kind: 'sown-indoors', plantingIds: ['a'] });
    g.beds[0].plantings[0].sownIndoorsOn = '2027-02-20';
    expect(agenda(g, weather('2027-02-20', [5, 5, 5, 5, 5, 5, 5, 5])).some((i) => i.id.startsWith('task-start-indoors'))).toBe(false);
  });

  it('holds planting out while frost is forecast, and notes cold nights for warm crops', () => {
    const p = getPlant('tomato');
    const chk = plantOutCheck(p, weather('2027-04-27', [8, 1.5, 6, 12, 12, 12, 12, 12]).daily, '2027-04-27');
    expect(chk.frost?.date).toBe('2027-04-28');
    expect(chk.cold?.date).toBe('2027-04-29');
    expect(plantOutCheck(getPlant('kale'), weather('2027-04-27', [1, 1, 1]).daily, '2027-04-27').frost).toBeUndefined(); // hardy

    const g = gardenWith([tomato('a', { sownIndoorsOn: '2027-02-25' })]);
    // Planting out is due tomorrow (Apr 29); frost is forecast the night after.
    const frosty = agenda(g, weather('2027-04-28', [9, 9, 0.5, 11, 12, 12, 12, 12]));
    const hold = frosty.find((i) => i.id.startsWith('hold-transplant'));
    expect(hold?.category).toBe('frost');
    expect(hold?.title).toMatch(/Wait to plant out Tomato: 33°F forecast/);
    expect(hold?.action).toBeUndefined();
    expect(frosty.some((i) => i.id.startsWith('task-transplant'))).toBe(false);

    const mild = agenda(g, weather('2027-04-28', [12, 13, 13, 14, 14, 14, 14, 14]));
    const go = mild.find((i) => i.id.startsWith('task-transplant'));
    expect(go?.title).toBe('Plant out Tomato in Bed 1');
    expect(go?.detail).toMatch(/8 weeks old/);
    expect(go?.action).toEqual({ kind: 'planted', plantingIds: ['a'] });
  });

  it('never schedules tender transplants in the week after last frost, and prefers the packet date', () => {
    const site = gardenWith().site;
    const season = seasonFor(site, 2027);
    const [win] = plantingWindows(getPlant('marigold'), 'transplant', season);
    expect(win[0].getTime()).toBeGreaterThanOrEqual(addDays(season.lastFrost, 7).getTime());
    const bed = newBed({ widthFt: 4, lengthFt: 4 });
    const r = scheduleSlot(bed, site, getPlant('tomato'), 'transplant', 0, 0, 2027);
    expect(r.ok && isoDate(r.start)).toBe(isoDate(addDays(season.lastFrost, 14)));
  });

  it('moves planned crops when the frost dates change', () => {
    const g = gardenWith([
      tomato('spring'),
      tomato('planted', { col: 1, plantedOn: '2027-04-29' }),
      { id: 'fall', plantId: 'spinach', col: 2, row: 0, method: 'direct', season: 2027, plannedOn: '2027-09-13' },
    ]);
    const { garden, moved } = withFrostDates(g, { lastFrost: '03-16', firstFrost: '11-23' }, new Date(2026, 10, 6));
    const by = (id: string) => garden.beds[0].plantings.find((p) => p.id === id)!;
    expect(moved).toBe(2);
    expect(by('spring').plannedOn).toBe('2027-03-30'); // 30 days earlier, with the last frost
    expect(by('planted').plannedOn).toBe('2027-04-29');
    expect(by('fall').plannedOn).toBe('2027-10-12'); // 29 days later, with the first frost
    expect(garden.site.lastFrost).toBe('03-16');
  });

  it('reads checks as one line per crop or pair', () => {
    const bed = newBed({ widthFt: 4, lengthFt: 4, plantings: [tomato('a'), tomato('b', { col: 1 }), { ...tomato('c', { col: 0 }), plantId: 'pepper' }] });
    const site = gardenWith().site;
    const sun = (c: number) => (c === 0 ? 5.2 : 5.6);
    const lines = warningLines(bedWarnings(bed, site, sun, 2027));
    const low = lines.find((l) => l.message.startsWith('Tomato needs'));
    expect(low?.count).toBe(2);
    expect(low?.message).toMatch(/5\.2–5\.6h/);
    expect(lines.some((l) => /overlap/.test(l.message))).toBe(true); // pepper and tomato share square A1
  });
});
