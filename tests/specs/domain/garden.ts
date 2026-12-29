// Setting up a garden, opening saved ones, and moving house.
import { expect } from 'vitest';
import { buildFullBackup, parseBackup, toBase64 } from '../../../src/core/gardenfile/fullbackup.ts';
import { withFrostDates } from '../../../src/core/gardenfile/location.ts';
import { migrateGarden } from '../../../src/core/gardenfile/migrate.ts';
import { gardenProblem } from '../../../src/core/gardenfile/problems.ts';
import { repairGarden } from '../../../src/core/gardenfile/repair.ts';
import { clearSample, confirmStep, firstOpenStep, hasSampleData, setupSteps } from '../../../src/core/gardenfile/setup.ts';
import { parseHash } from '../../../src/core/model/links.ts';
import type { DailyWeather, Garden, Obstacle, Pt, SetupStepId } from '../../../src/core/model/types.ts';
import { addDays, isoDate, parseIso } from '../../../src/core/shared/util.ts';
import { polygonArea, setBoundary } from '../../../src/core/site/lot.ts';
import { distanceKm, estimateFrostDates, frostDatesStale } from '../../../src/core/weather/weather.ts';
import { bed, gardenWith, planting, sample, today } from '../../support/gardens.ts';
import { randomGarden } from '../../support/random.ts';
import { savedGarden } from '../../support/saved.ts';
import type { Steps } from '../steps.ts';

const monthDay = (words: string) => isoDate(new Date(`${words}, 2026 12:00`)).slice(5);
const kinds = (g: Garden, kind: Obstacle['kind']) => g.site.obstacles.filter((o) => o.kind === kind).length;
const step = (g: Garden) => firstOpenStep(setupSteps(g));

/** Ten years with one night below freezing at each end of the cold season. */
function winters(last: string, first: string): DailyWeather[] {
  const out: DailyWeather[] = [];
  for (let d = parseIso('2014-01-01'); d < parseIso('2025-01-01'); d = addDays(d, 1)) {
    const date = isoDate(d);
    out.push({ date, tMaxC: 20, tMinC: [last, first].includes(date.slice(5)) ? -2 : 8, precipMm: 0, et0Mm: 3, forecast: false });
  }
  return out;
}

const DAMAGE: Record<string, (g: any) => void> = {
  'the beds are missing': (g) => delete g.beds,
  'a bed has no width': (g) => delete g.beds[0].widthFt,
  'the journal is a word': (g) => (g.journal = 'lots'),
  'two beds have the same id': (g) => (g.beds[1].id = g.beds[0].id),
  'a tree stands nowhere': (g) => delete g.site.obstacles.find((o: Obstacle) => o.kind === 'tree').x,
  'the last frost is "sometime"': (g) => (g.site.lastFrost = 'sometime'),
};

export const gardenSteps = (steps: Steps) => steps
  .on('I have never used Jardin before', (w) => void (w.garden = sample()))
  .on('the sample yard', (w) => void (w.garden = sample()))
  .on('the garden is a sample yard of {number} by {number} feet', (w, wide, deep) => {
    expect([w.garden.site.widthFt, w.garden.site.depthFt]).toEqual([wide, deep]);
  })
  .on('it has beds, trees, buildings and fences to explore', ({ garden }) => {
    expect(garden.beds.length).toBeGreaterThan(0);
    for (const kind of ['tree', 'building', 'fence'] as const) expect(kinds(garden, kind)).toBeGreaterThan(0);
  })
  .on('the site steps say the sample has not been replaced yet', ({ garden }) => {
    expect(hasSampleData(garden)).toBe(true);
    expect(setupSteps(garden).find((s) => s.id === 'beds')?.done).toBe(false);
  })
  .on('I clear the sample', (w) => {
    w.before = w.garden;
    w.garden = clearSample(w.garden);
  })
  .on('there are no beds, trees, buildings or fences left', ({ garden }) => {
    expect(garden.beds).toEqual([]);
    expect(garden.site.obstacles).toEqual([]);
  })
  .on('the location and the frost dates are kept', ({ garden, before }) => {
    for (const key of ['lat', 'lon', 'lastFrost', 'firstFrost'] as const) expect(garden.site[key]).toBe(before.site[key]);
  })
  .on('the first open step is {string}', ({ garden }, id) => expect(step(garden)).toBe(id))
  .on('I confirm the step {string}', (w, id: SetupStepId) => void (w.garden = confirmStep(w.garden, id)))

  .on('I trace a lot with corners at {text}', (w, corners: string) => {
    w.before = w.garden;
    w.garden = setBoundary(w.garden, corners.split(' and ').map((c) => c.split(',').map(Number) as Pt));
  })
  .on('the lot is {number} by {number} feet', ({ garden }, wide, deep) => expect([garden.site.widthFt, garden.site.depthFt]).toEqual([wide, deep]))
  .on('the lot covers {number} square feet', ({ garden }, area) => expect(polygonArea(garden.site.boundary)).toBeCloseTo(area, 5))
  .on('the beds keep their place relative to the trees', ({ garden, before }) => {
    const gap = (g: Garden) => {
      const oak = g.site.obstacles.find((o) => o.id === 'oak') as { x: number; y: number };
      return [g.beds[0].x - oak.x, g.beds[0].y - oak.y];
    };
    gap(garden).forEach((v, i) => expect(v).toBeCloseTo(gap(before)[i], 6));
  })

  .on('the aerial photo is placed at latitude {number} and longitude {number}', (w, lat, lon) => {
    const { site } = w.garden;
    w.garden = migrateGarden({ ...w.garden, site: { ...site, geo: { lat, lon, x: site.widthFt / 2, y: site.depthFt / 2 } } }, today());
  })
  .on("the garden's location is within {number} km of latitude {number} and longitude {number}", ({ garden }, km, lat, lon) => {
    expect(distanceKm(garden.site, { lat, lon })).toBeLessThan(km);
  })
  .on('the frost dates are marked as needing a check', ({ garden }) => expect(frostDatesStale(garden.site)).toBe(true))
  .on('ten years of weather whose last freeze is on {text} and first freeze is on {text}', (w, last, first) => {
    w.days = winters(monthDay(last), monthDay(first));
  })
  .on('the frost dates are estimated for latitude {number}', (w, lat) => void (w.frost = estimateFrostDates(w.days, lat)))
  .on('the last frost is {string} and the first frost is {string}', ({ frost }, last, first) => expect(frost).toMatchObject({ lastFrost: last, firstFrost: first }))

  .on('a bed with a tomato planned for May 1 and a kale planted on March 20', (w) => {
    w.garden = gardenWith(bed(4, 4, [
      planting('tomato', { id: 'tomato', season: 2028, plannedOn: '2028-05-01' }),
      planting('kale', { id: 'kale', col: 1, season: 2028, plannedOn: '2028-03-20', plantedOn: '2028-03-20' }),
    ]));
  })
  .on('the last frost moves from April 15 to April 25', (w) => {
    expect(w.garden.site.lastFrost).toBe('04-15');
    w.garden = withFrostDates(w.garden, { lastFrost: '04-25' }, today()).garden;
  })
  .on('the tomato is planned for May 11', ({ garden }) => expect(garden.beds[0].plantings.find((p: { id: string }) => p.id === 'tomato').plannedOn).toBe('2028-05-11'))
  .on('the kale is still planted on March 20', ({ garden }) => expect(garden.beds[0].plantings.find((p: { id: string }) => p.id === 'kale').plantedOn).toBe('2028-03-20'))
  .on('the location is changed to latitude {number} and longitude {number}', (w, lat, lon) => void (w.garden = { ...w.garden, site: { ...w.garden.site, lat, lon } }))
  .on('the garden is refused because {string}', ({ garden }, reason) => expect(gardenProblem(garden)?.toLowerCase()).toContain(reason))

  // Opening saved files
  .on('a garden file from {text}', (w, version) => {
    w.saved = savedGarden(version);
    w.garden = structuredClone(w.saved);
  })
  .on('a saved garden with a planting of {string}', (w, crop) => {
    const g = sample();
    g.beds[0].plantings.push(planting(crop, { id: 'odd', col: 3, row: 7 }));
    w.garden = JSON.parse(JSON.stringify(g));
  })
  .on('a garden file with fields from a newer version', (w) => {
    const g: any = sample();
    Object.assign(g, { compostHeap: { turned: '2027-05-01' } });
    Object.assign(g.beds[0], { hoops: 3 });
    Object.assign(g.beds[0].plantings[0], { rootstock: 'M9' });
    w.garden = JSON.parse(JSON.stringify(g));
  })
  .on('the garden is opened', (w) => {
    expect(gardenProblem(w.garden)).toBeNull();
    w.garden = migrateGarden(w.garden, today());
  })
  .on('every bed, planting, journal entry and seed packet is still there', ({ garden, saved }) => {
    const ids = (g: any) => ({
      beds: g.beds.map((b: any) => [b.id, b.name, (b.plantings ?? []).map((p: any) => [p.id, p.plantId, p.col, p.row, p.plantedOn])]),
      journal: (g.journal ?? []).map((e: any) => [e.date, e.kind, e.qty, e.text]),
      seeds: (g.seeds ?? []).map((s: any) => [s.id, s.plantId, s.year]),
    });
    expect(ids(garden)).toEqual(ids(saved));
  })
  .on('the garden can be saved again', ({ garden }) => expect(gardenProblem(JSON.parse(JSON.stringify(garden)))).toBeNull())
  .on('those fields are still in the garden', ({ garden }) => {
    expect(garden.compostHeap).toEqual({ turned: '2027-05-01' });
    expect(garden.beds[0].hoops).toBe(3);
    expect(garden.beds[0].plantings[0].rootstock).toBe('M9');
  })
  .on('a garden file where {text}', (w, damage) => {
    w.garden = JSON.parse(JSON.stringify(sample()));
    DAMAGE[damage](w.garden);
  })
  .on('{number} garden files with random parts missing or wrong', (w, count) => void (w.files = Array.from({ length: count }, (_, i) => randomGarden(i + 1))))
  .on('each one is either refused with a reason or can be opened and saved', ({ files }) => {
    let refused = 0;
    for (const file of files) {
      const text = JSON.stringify(file);
      const problem = gardenProblem(file);
      if (problem) {
        refused++;
        expect(problem.length).toBeGreaterThan(10);
        // What the server can put right, it opens; the rest it leaves alone.
        const repaired = repairGarden(JSON.parse(text), today());
        if (repaired) expect(gardenProblem(repaired.garden), text.slice(0, 300)).toBeNull();
      } else expect(gardenProblem(JSON.parse(JSON.stringify(migrateGarden(JSON.parse(text), today())))), text.slice(0, 300)).toBeNull();
    }
    // Both kinds turned up, so the check checked something.
    expect(refused).toBeGreaterThan(files.length / 10);
    expect(refused).toBeLessThan(files.length);
  })

  // Moving to another computer
  .on('the sample yard with {number} sky photos', (w, count) => {
    const g = sample();
    w.photos = new Map(Array.from({ length: count }, (_, i) => [`photo${i}abc`, toBase64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, i, 7, 7, 7, 0xff, 0xd9]))]));
    g.site.skyPhotos = [...w.photos.keys()].map((id) => ({ id, x: 10, y: 10 }) as never);
    g.notify = { ...g.notify, via: 'pushover', service: 'notify.my_phone' };
    w.garden = g;
  })
  .on('I download a full backup', async (w) => {
    const { parts } = await buildFullBackup(w.garden, async (id) => w.photos.get(id) ?? null, () => {});
    w.file = parts.join('');
  })
  .on('I restore it on another computer', (w) => void (w.restored = parseBackup(w.file)))
  .on('the garden and both photos are the same', ({ garden, photos, restored }) => {
    const { notify: _, ...rest } = garden;
    expect(restored.garden).toEqual(JSON.parse(JSON.stringify(rest)));
    expect(restored.photos).toEqual([...photos]);
  })
  .on('the file holds no passwords, keys or notification settings', ({ file }) => {
    expect(file).not.toMatch(/token|password|secret|"notify"|pushover|notify\.my_phone/i);
  })

  .on('I open the address {string}', (w, address) => void (w.target = parseHash(address)))
  .on('the page is {string} and the bed is {string}', ({ target }, page, bedId) => {
    expect(target?.tab ?? 'none').toBe(page);
    expect(target?.bed ?? 'none').toBe(bedId);
  });

