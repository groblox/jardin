// Features ported from the cloud branch's "round 3" (2026-11-07): bed resizing that keeps plantings,
// succession sowing, the seed box / shopping list, the two-week look-ahead, and a NaN-safe water model.
import { describe, it, expect } from 'vitest';
import { simulateWater } from '../src/core/water/balance.ts';
import { bedWarnings, plantingsOutside } from '../src/core/planning/bed.ts';
import { nextSuccession } from '../src/core/planning/succession.ts';
import { plantingStart } from '../src/core/planning/occupancy.ts';
import { seedNeeds, isSeedOld, expectedGermination, shoppingListText } from '../src/core/planning/seeds.ts';
import { sowIndoorsDate } from '../src/core/planning/seedstart.ts';
import { upcomingTasks } from '../src/core/today/today.ts';
import { gardenTasks } from '../src/core/planning/tasks.ts';
import { migrateGarden } from '../src/core/gardenfile/migrate.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { PLANT_BY_ID } from '../src/core/crops/plants.ts';
import type { BedPlanting, DailyWeather, Garden } from '../src/core/model/types.ts';
import { addDays, isoDate } from '../src/core/shared/util.ts';

const site = sampleGarden(new Date(2026, 0, 15)).site;

function garden(beds: Garden['beds'], extra: Partial<Garden> = {}): Garden {
  return { version: 1, site, beds, journal: [], seeds: [], notify: { dailyDigest: false, digestHour: 7, frostAlerts: false, publishSensors: false }, updatedAt: '', ...extra } as Garden;
}

describe('water model', () => {
  it('ignores corrupt irrigation events instead of poisoning the balance with NaN', () => {
    const bed = newBed({ id: 'b' });
    const w: DailyWeather[] = [{ date: '2026-07-09', tMaxC: 30, tMinC: 18, precipMm: 0, et0Mm: 5, forecast: false }];
    const events = [
      { id: 'e1', bedId: 'b', start: '2026-07-09T12:00:00Z', minutes: NaN, depthMm: NaN, source: 'manual' as const },
      { id: 'e2', bedId: 'b', start: 'not a date', minutes: 5, depthMm: 3, source: 'manual' as const },
    ];
    const sim = simulateWater(bed, w, events, { utcOffsetSeconds: 0 });
    expect(Number.isFinite(sim.days[0].depletion)).toBe(true);
    expect(sim.days[0].irrigation).toBe(0);
  });
});

describe('bed resizing', () => {
  it('flags plantings that no longer fit instead of losing them', () => {
    const plantings: BedPlanting[] = [
      { id: 'a', plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 2026 },
      { id: 'b', plantId: 'carrot', col: 3, row: 3, method: 'direct', season: 2026 },
      { id: 'c', plantId: 'zucchini', col: 1, row: 1, method: 'transplant', season: 2026 }, // 2×2 → cols 1-2
    ];
    const bed = newBed({ widthFt: 2, lengthFt: 4, plantings });
    expect(plantingsOutside(bed).map((p) => p.id).sort()).toEqual(['b', 'c']);
    const w = bedWarnings(bed, site, undefined, 2026);
    expect(w.some((x) => x.level === 'bad' && /fall outside/.test(x.message))).toBe(true);
    expect(plantingsOutside({ ...bed, widthFt: 4 })).toEqual([]);
  });
});

describe('succession sowing', () => {
  it('schedules the next sowing in a nearby free square and extends the chain', () => {
    const first: BedPlanting = { id: 'l1', plantId: 'leaf-lettuce', col: 0, row: 0, method: 'direct', season: 2026, plannedOn: '2026-03-20' };
    let bed = newBed({ widthFt: 4, lengthFt: 4, plantings: [first] });
    const r1 = nextSuccession(bed, site, first);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(isoDate(r1.start)).toBe('2026-04-03'); // successionDays 14
    expect(Math.hypot(r1.col, r1.row)).toBe(1); // an adjacent square
    bed = { ...bed, plantings: [...bed.plantings, { id: 'l2', plantId: 'leaf-lettuce', col: r1.col, row: r1.row, method: 'direct', season: 2026, plannedOn: isoDate(r1.start) }] };
    const r2 = nextSuccession(bed, site, first);
    expect(r2.ok && isoDate(r2.start)).toBe('2026-04-17');
  });

  it('refuses for perennials', () => {
    const pl: BedPlanting = { id: 'c', plantId: 'chive', col: 0, row: 0, method: 'transplant', season: 2026 };
    expect(nextSuccession(newBed({ plantings: [pl] }), site, pl).ok).toBe(false);
  });
});

describe('seed box and shopping list', () => {
  const plantings: BedPlanting[] = [
    { id: 't1', plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 2027 },
    { id: 't2', plantId: 'tomato', col: 1, row: 0, method: 'transplant', season: 2027 },
    { id: 't3', plantId: 'tomato', col: 2, row: 0, method: 'transplant', season: 2027, bought: true }, // bought as a plant
    { id: 'c1', plantId: 'carrot', col: 0, row: 1, method: 'direct', season: 2027 },
    { id: 'b1', plantId: 'bean', col: 1, row: 1, method: 'direct', season: 2027, plantedOn: '2027-05-01' }, // already in: not needed
    { id: 'po', plantId: 'potato', col: 2, row: 1, method: 'direct', season: 2027 },
    { id: 'pe', plantId: 'pepper', col: 3, row: 0, method: 'transplant', season: 2027 },
    { id: 'ep', plantId: 'eggplant', col: 3, row: 1, method: 'transplant', season: 2027, sownIndoorsOn: '2027-02-20' }, // seed already used
    { id: 'pa', plantId: 'parsnip', col: 0, row: 2, method: 'direct', season: 2027 },
  ];
  const g = garden([newBed({ widthFt: 4, lengthFt: 4, plantings })], {
    seeds: [
      { id: 's1', plantId: 'tomato', year: 2026, amount: 'half' },
      { id: 's2', plantId: 'carrot', year: 2022, amount: 'low' },
      { id: 's3', plantId: 'pepper', year: 2026, amount: 'empty' },
    ],
  });
  const needs = seedNeeds(g, 2027);
  const by = (id: string, how?: string) => needs.find((n) => n.plantId === id && (!how || n.how === how))!;

  it('classifies have / old / need / buy and skips crops already planted or sown', () => {
    expect(by('tomato', 'start-indoors').status).toBe('have');
    expect(by('tomato', 'buy-plants').status).toBe('buy');
    expect(by('carrot').status).toBe('old');
    expect(by('pepper').status).toBe('need'); // the only packet is empty
    expect(by('potato').status).toBe('buy');
    expect(by('potato').how).toBe('plant-sets');
    expect(needs.find((n) => n.plantId === 'bean')).toBeUndefined();
    expect(needs.find((n) => n.plantId === 'eggplant')).toBeUndefined();
  });

  it('counts seeds and cells the way the Seed starting card does', () => {
    const t = by('tomato', 'start-indoors');
    expect(t.plants).toBe(2);
    expect(t.cells).toBe(3); // cellsFor(2) = max(3, 2.5)
    expect(t.seeds).toBe(6); // two per cell
    expect(by('carrot').plants).toBe(16);
    expect(by('carrot').seeds).toBe(67); // old seed: 16 / (0.6 × 0.5) × 1.25 = 66.7
    expect(by('parsnip').seeds).toBe(Math.ceil((by('parsnip').plants / 0.5) * 1.25)); // newer crops have their own figures
  });

  it('dates indoor starts back from planting out, like the seed-starting plan', () => {
    const tomato = PLANT_BY_ID.tomato;
    const out = plantingStart(plantings[0], site);
    expect(by('tomato', 'start-indoors').by).toBe(isoDate(sowIndoorsDate(tomato, out)));
    expect(needs.map((n) => n.by)).toEqual([...needs.map((n) => n.by)].sort());
  });

  it('seed age helpers and text list', () => {
    expect(isSeedOld({ id: 'x', plantId: 'onion', year: 2025 }, 2027)).toBe(true);
    expect(isSeedOld({ id: 'x', plantId: 'cucumber', year: 2023 }, 2027)).toBe(false);
    expect(expectedGermination('onion', { id: 'x', plantId: 'onion', year: 2027 }, 2027)).toBe(0.7);
    const txt = shoppingListText(needs, 2027);
    expect(txt).toContain('Carrot: 67 seeds');
    expect(txt).not.toMatch(/Tomato: \d+ seeds/); // the indoor start is covered by the seed box
    expect(txt).toContain('Tomato: 1 plants');
  });

  it('migration adds an empty seed box to older saves; the sample has a few packets', () => {
    const old = { ...g } as Garden;
    delete old.seeds;
    expect(migrateGarden(old).seeds).toEqual([]);
    expect(sampleGarden(new Date(2026, 0, 15)).seeds?.length).toBeGreaterThan(0);
  });
});

describe('two-week look-ahead', () => {
  it('lists jobs after the agenda horizon up to day 14, sorted', () => {
    const plantings: BedPlanting[] = [
      { id: 'a', plantId: 'pea', col: 0, row: 0, method: 'direct', season: 2026, plannedOn: '2026-03-12' },
      { id: 'b', plantId: 'spinach', col: 1, row: 0, method: 'direct', season: 2026, plannedOn: '2026-03-03' },
      { id: 'c', plantId: 'radish', col: 2, row: 0, method: 'direct', season: 2026, plannedOn: '2026-03-25' },
    ];
    const g = garden([newBed({ widthFt: 4, lengthFt: 4, plantings })]);
    const up = upcomingTasks(g, '2026-03-01');
    expect(up.map((t) => t.date)).toEqual(['2026-03-12']); // spinach (Mar 3) is on the agenda; radish is beyond 14 days
    expect(up[0].kind).toBe('direct-sow');
    const later = upcomingTasks(g, '2026-03-01', 30).map((t) => t.date);
    expect(later).toEqual([...later].sort());
    expect(later.every((d) => d > '2026-03-04' && d <= '2026-03-31')).toBe(true);
  });

  it('leaves seed starting to the agenda for its first week (the agenda shows it 7 days ahead)', () => {
    const pl: BedPlanting = { id: 't', plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 2026 };
    const g = garden([newBed({ plantings: [pl] })]);
    const sow = gardenTasks(g, 2026).find((t) => t.kind === 'start-indoors')!;
    const iso = (n: number) => isoDate(addDays(new Date(`${sow.date}T12:00:00`), n));
    expect(upcomingTasks(g, iso(-5)).some((t) => t.kind === 'start-indoors')).toBe(false);
    expect(upcomingTasks(g, iso(-10)).some((t) => t.kind === 'start-indoors')).toBe(true);
  });

  it('includes next season’s jobs that fall before this year’s first frost', () => {
    // Long season (first frost Nov 23): on Oct 31 the planning year is still 2026, but a 2027 plan's
    // seed starting is already coming up.
    const south = { ...site, lastFrost: '03-16', firstFrost: '11-23' };
    const pl: BedPlanting = { id: 't', plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 2027, plannedOn: '2027-01-05' };
    const g = { ...garden([newBed({ plantings: [pl] })]), site: south };
    const sow = gardenTasks(g, 2027).find((t) => t.kind === 'start-indoors')!;
    expect(sow.date > '2026-10-31' && sow.date < '2026-11-23').toBe(true);
    const tenBefore = isoDate(addDays(new Date(`${sow.date}T12:00:00`), -10));
    expect(upcomingTasks(g, tenBefore).some((t) => t.kind === 'start-indoors' && t.date === sow.date)).toBe(true);
  });

  it('hides side-dress jobs already logged in the journal', () => {
    const pl: BedPlanting = { id: 't', plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 2026, plantedOn: '2026-05-01' };
    const g = garden([newBed({ name: 'Bed 1', plantings: [pl] })]);
    const first = upcomingTasks(g, '2026-05-20').find((t) => t.kind === 'side-dress')!;
    expect(first).toBeTruthy();
    const logged = { ...g, journal: [{ id: 'j', date: '2026-05-22', kind: 'fertilize' as const, text: first.title }] };
    expect(upcomingTasks(logged, '2026-05-20').some((t) => t.kind === 'side-dress' && t.date === first.date)).toBe(false);
  });
});
