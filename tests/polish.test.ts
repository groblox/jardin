// Polish pass: crops this version doesn't know, one season per harvest, and damaged garden files.
import { describe, it, expect } from 'vitest';
import type { BedPlanting, Garden, JournalEntry } from '../src/core/model/types.ts';
import { defaultIrrigation, newBed } from '../src/core/gardenfile/defaults.ts';
import { gardenProblem } from '../src/core/gardenfile/problems.ts';
import { migrateGarden } from '../src/core/gardenfile/migrate.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { bedSummary, bedWarnings, plantingsOutside } from '../src/core/planning/bed.ts';
import { occupancyAt, plantingInterval, squareHistory } from '../src/core/planning/occupancy.ts';
import { gardenTasks } from '../src/core/planning/tasks.ts';
import { seasonYields } from '../src/core/planning/journal.ts';
import { getPlantGuide } from '../src/core/crops/plantguides.ts';
import { periodDates } from '../src/core/sun/samples.ts';
import { parseBackup } from '../src/core/gardenfile/fullbackup.ts';
import { isValveEntity } from '../src/core/water/valves.ts';
import { parseIso } from '../src/core/shared/util.ts';

const TODAY = parseIso('2026-12-21');

describe('a crop this version does not know', () => {
  const odd: BedPlanting = { id: 'odd', plantId: 'dragonfruit', col: 0, row: 0, method: 'direct', season: 2027 };
  const garden = sampleGarden(TODAY);
  const bed = { ...newBed({ id: 'b', widthFt: 4, lengthFt: 4 }), plantings: [odd] };

  it('takes no time or squares, with or without a date, instead of throwing', () => {
    const iv = plantingInterval(odd, garden.site);
    expect(iv.end).toEqual(iv.start);
    expect(Number.isNaN(iv.start.getTime())).toBe(false);
    expect(plantingInterval({ ...odd, plantedOn: '2027-05-01' }, garden.site).end).toEqual(parseIso('2027-05-01'));
    expect(plantingInterval({ ...odd, plannedOn: '2027-05-01' }, garden.site).start).toEqual(parseIso('2027-05-01'));
    expect(occupancyAt(bed, garden.site, parseIso('2027-05-01')).every((x) => x === null)).toBe(true);
  });

  it('is left out of squares, checks, totals and tasks, and kept in the garden', () => {
    expect(squareHistory(bed, garden.site, 0, 0)).toEqual([]);
    // The bed check only names it.
    expect(bedWarnings(bed, garden.site)).toEqual([expect.objectContaining({ level: 'info', message: expect.stringContaining('dragonfruit') })]);
    expect(plantingsOutside({ ...bed, plantings: [{ ...odd, col: 9 }] })).toEqual([]);
    expect(bedSummary(bed, garden.site, 2027, TODAY).counts.size).toBe(0);
    expect(() => gardenTasks({ ...garden, beds: [bed] }, 2027)).not.toThrow();
    expect(migrateGarden({ ...garden, beds: [bed] }, TODAY).beds[0].plantings.map((p) => p.plantId)).toEqual(['dragonfruit']);
  });

  it('has no growing guide, nor does a name inherited from Object', () => {
    for (const id of ['dragonfruit', 'constructor', 'toString', '__proto__', '', null, undefined]) expect(getPlantGuide(id)).toBeUndefined();
    expect(getPlantGuide('tomato')?.botanical).toContain('Solanum');
  });
});

describe('a harvest counts towards one season', () => {
  const harvest = (id: string, date: string): JournalEntry => ({ id, date, kind: 'harvest', plantId: 'kale', qty: 1, unit: 'lb' });
  const garden: Garden = { ...sampleGarden(TODAY), journal: [harvest('a', '2026-12-09'), harvest('b', '2027-03-20'), harvest('c', '2027-11-25')] };
  const lb = (season: number) => seasonYields(garden, season).find((y) => y.plantId === 'kale')?.harvestedLb ?? 0;

  it('so a December picking is not also next year’s', () => {
    expect([lb(2026), lb(2027), lb(2028)]).toEqual([1, 2, 0]);
  });
});

describe('damaged garden files', () => {
  const good = sampleGarden(TODAY);
  const withBeds = (beds: unknown[]) => ({ ...good, beds }) as unknown as Garden;

  it('accepts real gardens, old ones included', () => {
    expect(gardenProblem(good)).toBeNull();
    const { journal: _j, seeds: _s, notify: _n, ...old } = good;
    expect(gardenProblem(old)).toBeNull();
    expect(gardenProblem({ ...good, beds: [] })).toBeNull();
  });

  it.each([
    ['not an object', null],
    ['a newer format', { ...good, version: 2 }],
    ['a null bed', withBeds([null])],
    ['a bed with no size', withBeds([{ id: 'b', name: 'Back' }])],
    ['a bed of zero width', withBeds([{ ...good.beds[0], widthFt: 0 }])],
    ['plantings that are not a list', withBeds([{ ...good.beds[0], plantings: 'x' }])],
    ['a null planting', withBeds([{ ...good.beds[0], plantings: [null] }])],
    ['a null obstacle', { ...good, site: { ...good.site, obstacles: [null] } }],
    ['a journal that is not a list', { ...good, journal: {} }],
    ['a null seed packet', { ...good, seeds: [null] }],
  ])('refuses %s with a message', (_what, g) => {
    expect(gardenProblem(g)).toEqual(expect.any(String));
  });

  it('names the bed, and a restore says nothing changed', () => {
    expect(() => parseBackup(JSON.stringify(withBeds([{ id: 'b', name: 'Back' }])))).toThrow('Bed “Back” is damaged (it needs an id, a width and a length). Nothing was restored.');
  });

  it('fills in what a trimmed bed leaves out', () => {
    const { obstacles: _o, ...site } = good.site;
    const bare = { ...good, site, beds: [{ id: 'b', name: 'B', x: 0, y: 0, widthFt: 4, lengthFt: 4, irrigation: { mode: 'off' } }] } as unknown as Garden;
    expect(gardenProblem(bare)).toBeNull();
    const m = migrateGarden(bare, TODAY);
    expect(m.site.obstacles).toEqual([]);
    expect(m.beds[0].plantings).toEqual([]);
    expect(m.beds[0].irrigation).toEqual({ ...defaultIrrigation(), mode: 'off' });
  });
});

describe('small guards', () => {
  it('knows which entities are valves', () => {
    for (const ok of ['switch.bed_1', 'valve.drip', 'input_boolean.pump']) expect(isValveEntity(ok)).toBe(true);
    for (const no of ['sensor.moisture', 'lock.door', 'light.porch', 'switch.', 'switch.a b', 'switch.a/../x', 'bed_1']) expect(isValveEntity(no)).toBe(false);
  });

  it('computes a one-day sun map for the date given', () => {
    const d = parseIso('2027-06-01');
    expect(periodDates(sampleGarden(TODAY).site, 'date', 2027, d)).toEqual([d]);
  });
});
