// Planning the beds: squares, neighbours, rotation, filling a bed, seeds, and what comes out of it.
import { expect } from 'vitest';
import type { Bed, BedPlanting, Garden, SeedPacket } from '../../../src/core/model/types.ts';
import { PLANT_BY_ID } from '../../../src/core/crops/plants.ts';
import { baselinePlants, buildAdviceRequest, buildPrompt, parseAdvice } from '../../../src/core/planning/advice.ts';
import { emptySquares, unitsFor, type FillBed, type FillOptions } from '../../../src/core/planning/autofill/model.ts';
import { applyPlan, fillCandidates, planFill } from '../../../src/core/planning/autofill/plan.ts';
import { bedWarnings, goodCompany, plantCount } from '../../../src/core/planning/bed.ts';
import { pickedText, seasonYields, usualUnit } from '../../../src/core/planning/journal.ts';
import { cellsOf, occupancyAt, plantingInterval } from '../../../src/core/planning/occupancy.ts';
import { placeCrop, successionPlanting } from '../../../src/core/planning/place.ts';
import { germinationError, packetCondition, seedNeeds } from '../../../src/core/planning/seeds.ts';
import { plantingHow } from '../../../src/core/planning/seedstart.ts';
import { simulateSeason, type SeasonSim } from '../../../src/core/planning/simulate.ts';
import { copySeasonPlan } from '../../../src/core/planning/succession.ts';
import { allNumbers } from '../../support/numbers.ts';
import { addDays, isoDate, parseIso } from '../../../src/core/shared/util.ts';
import { bed, gardenWith, growing, plant, planting, TODAY, today, YEAR } from '../../support/gardens.ts';
import type { Steps, World } from '../steps.ts';

const site = gardenWith().site;
const fillOptions: FillOptions = { site, season: YEAR + 1, notBefore: today() };
const first = (w: World): BedPlanting => w.bed.plantings[0];
const messages = (b: Bed, season = YEAR) => bedWarnings(b, site, undefined, season).map((x) => `${x.level}: ${x.message}`);
const seedBox = (plantId: string, age: number): SeedPacket => ({ id: 'packet', plantId, year: YEAR + 1 - age, amount: 'full' });
const picked = (garden: Garden, date: string, plantId: string, qty: number, unit: string) => garden.journal.push({ id: `e${garden.journal.length}`, date, kind: 'harvest', plantId, qty, unit: unit as never });

export const bedSteps = (steps: Steps) => steps
  .on('an empty {number} by {number} foot bed', (w, wide, long) => void (w.bed = bed(wide, long)))
  .on('an empty {number} by {number} foot bed in full sun', (w, wide, long) => void (w.bed = bed(wide, long)))
  .on('I plant {string} in the first square', (w, crop) => void (w.bed = plant(w.bed, crop)))
  .on('the square holds {number} plants', (w, n) => expect(plantCount(first(w), PLANT_BY_ID[first(w).plantId])).toBe(n))
  .on('its neighbours to the right and below are taken', (w) => {
    expect(cellsOf(first(w))).toEqual(expect.arrayContaining([[0, 0], [1, 0], [0, 1], [1, 1]]));
    const taken = occupancyAt(w.bed, site, addDays(plantingInterval(first(w), site).start, 10));
    expect([taken[0], taken[1], taken[4]]).toEqual(Array(3).fill(first(w).id));
    expect(placeCrop(w.bed, site, { plant: PLANT_BY_ID.carrot, how: plantingHow(PLANT_BY_ID.carrot), col: 1, row: 1, season: YEAR, view: plantingInterval(first(w), site).start }).status).not.toBe('placed');
  })
  .on('{string} cannot go in column {number} of row {number}', (w, crop, col, row) => {
    expect(placeCrop(w.bed, site, { plant: PLANT_BY_ID[crop], how: plantingHow(PLANT_BY_ID[crop]), col: col - 1, row: row - 1, season: YEAR, view: parseIso(`${YEAR}-03-01`) })).toMatchObject({ status: 'refused' });
  })

  .on('I plan {string} in the first square for spring', (w, crop) => void (w.bed = plant(w.bed, crop, 0, 0, YEAR, parseIso(`${YEAR}-03-20`))))
  .on('I plan {string} in the first square after it', (w, crop) => void (w.bed = plant(w.bed, crop, 0, 0, YEAR, plantingInterval(first(w), site).end)))
  .on('the bean goes in when the radish comes out', (w) => {
    const [radish, bean] = w.bed.plantings.map((p: BedPlanting) => plantingInterval(p, site));
    expect(bean.start >= radish.end).toBe(true);
    // No sooner than the radish is out, and no later than the first day that is warm enough for a bean.
    expect(bean.start.getTime()).toBe(Math.max(radish.end.getTime(), plantingInterval(plant(bed(4, 4), 'bean').plantings[0], site).start.getTime()));
  })
  .on('the two never share the square on the same day', (w) => {
    const [a, b] = w.bed.plantings.map((p: BedPlanting) => plantingInterval(p, site));
    for (let d = parseIso(`${YEAR}-01-01`); d < parseIso(`${YEAR + 1}-01-01`); d = addDays(d, 1))
      expect(d >= a.start && d < a.end && d >= b.start && d < b.end).toBe(false);
  })

  .on('I plant {string} next to {string}', (w, one, other) => void (w.bed = plant(plant(bed(4, 4), one), other, 1)))
  .on('the bed check finds good company', (w) => expect(goodCompany(w.bed, site, YEAR).map((x) => x.message).join()).toMatch(/Tomato.*Basil|Basil.*Tomato/))
  .on('the bed check warns about bad company', (w) => {
    expect(messages(w.bed)).toContainEqual(expect.stringMatching(/^warn: .*poor companions/));
    expect(goodCompany(w.bed, site, YEAR)).toEqual([]);
  })
  .on('a bed that grew potatoes last year', (w) => void (w.bed = bed(4, 4, [planting('potato', { season: YEAR - 1, plantedOn: `${YEAR - 1}-04-01`, removedOn: `${YEAR - 1}-07-20` })])))
  .on('I plant {string} in the same squares', (w, crop) => void (w.bed = plant(w.bed, crop)))
  .on('the bed check warns about rotation', (w) => expect(messages(w.bed).join('\n')).toMatch(/(warn|bad): .*(nightshade|same family|last year|rotat)/i))
  .on('a bed that gets {number} hours of sun a day', (w, hours) => void Object.assign(w, { bed: bed(4, 4), hours }))
  .on('the bed check warns about too little sun', (w) => {
    expect(bedWarnings(w.bed, site, () => w.hours, YEAR)).toContainEqual(expect.objectContaining({ level: 'bad', sun: 3, message: expect.stringContaining('sun') }));
  })
  .on('a bed with trellised crops on its south side and lettuce to their north', (w) => {
    w.bed = bed(4, 4, [growing('cucumber', { row: 2 }), growing('leaf-lettuce', { row: 1 })]);
  })
  .on('the bed check warns about shading', (w) => {
    expect(messages(w.bed)).toContainEqual(expect.stringMatching(/^warn: Tall Cucumber .*will shade .*lettuce/i));
    const turned = bed(4, 4, [growing('cucumber', { row: 1 }), growing('leaf-lettuce', { row: 2 })]);
    expect(messages(turned).join()).not.toContain('shade');
  })

  .on('the planting of {string} is still there', ({ garden }, crop) => expect(garden.beds[0].plantings.filter((p: BedPlanting) => p.plantId === crop)).toHaveLength(1))
  .on('the bed check names it as a crop this version does not know', ({ garden }) => {
    expect(bedWarnings(garden.beds[0], garden.site, undefined, YEAR)).toContainEqual(expect.objectContaining({ level: 'info', message: expect.stringContaining('moon-melon') }));
  })
  .on("every page's numbers can still be worked out", ({ garden }) => void allNumbers(garden))

  .on('a bed planned for this season', (w) => {
    w.bed = plant(plant(plant(bed(4, 4), 'tomato'), 'basil', 1), 'carrot', 2);
    w.garden = gardenWith(w.bed);
  })
  .on('I copy the plan to next season', (w) => {
    let n = 0;
    w.copy = copySeasonPlan(w.bed, site, YEAR, YEAR + 1, () => `copy${++n}`).plantings;
  })
  .on('next season has the same crops in the same squares', ({ bed: b, copy }) => {
    const squares = (list: BedPlanting[]) => list.map((p) => `${p.plantId} ${p.col},${p.row}`).sort();
    expect(squares(copy)).toEqual(squares(b.plantings));
    expect(copy.every((p: BedPlanting) => p.season === YEAR + 1)).toBe(true);
  })
  .on('none of them is marked as planted', ({ copy }) => expect(copy.some((p: BedPlanting) => p.plantedOn)).toBe(false))

  .on('I ask for tomatoes, basil, carrots and lettuce', (w) => {
    w.asked = ['tomato', 'basil', 'carrot', 'leaf-lettuce'];
    const fill: FillBed = { bed: w.bed, sunAt: () => 8 };
    const plan = planFill([fill], { picks: w.asked.map((id: string) => ({ plantId: id, plants: unitsFor(PLANT_BY_ID[id], 8) })) }, fillOptions);
    w.bed = applyPlan(gardenWith(w.bed), plan).beds[0];
  })
  .on('every crop I asked for has at least one square', ({ asked, bed: b }) => {
    for (const id of asked) expect(b.plantings.some((p: BedPlanting) => p.plantId === id), id).toBe(true);
  })
  .on('no two plantings overlap', ({ bed: b }) => expect(messages(b, YEAR + 1).join()).not.toContain('overlap'))
  .on('the bed check finds no serious problem', ({ bed: b }) => expect(bedWarnings(b, site, () => 8, YEAR + 1).filter((x) => x.level === 'bad')).toEqual([]))

  .on('I sow {string} in succession in {number} squares', (w, crop, squares) => {
    w.bed = plant(w.bed, crop, 0, 0, YEAR, parseIso(`${YEAR}-04-01`));
    for (let i = 1; i < squares; i++) {
      const next = successionPlanting(w.bed, site, first(w));
      if (!next.ok) throw new Error(next.reason);
      w.bed = { ...w.bed, plantings: [...w.bed.plantings, next.planting] };
    }
  })
  .on('the sowings are at least {number} days apart', (w, days) => {
    const starts = w.bed.plantings.map((p: BedPlanting) => plantingInterval(p, site).start.getTime()).sort((a: number, b: number) => a - b);
    expect(starts).toHaveLength(3);
    for (let i = 1; i < starts.length; i++) expect((starts[i] - starts[i - 1]) / 86400000).toBeGreaterThanOrEqual(days);
  })

  // Help with the plan
  .on('the suggested number of {word} plants for {number} people is more than for {number}', (_w, crop, many, few) => {
    expect(baselinePlants(PLANT_BY_ID[crop], many)).toBeGreaterThan(baselinePlants(PLANT_BY_ID[crop], few));
  })
  .on('a garden with notes, an address and a Home Assistant probe', (w) => {
    const g = gardenWith(bed(4, 8, [planting('carrot', { season: YEAR + 1, note: 'Seeds from Aunt May', soilSensorEntity: 'sensor.back_yard_probe' })], { name: 'By the red gate' }));
    w.garden = { ...g, name: '12 Elm Street', site: { ...g.site, lat: 41.234567, lon: -87.654321 } };
  })
  .on('a question for Claude is written', (w) => {
    const beds = w.garden.beds.map((b: Bed) => ({ bed: b, sunAt: () => 7 }));
    w.free = emptySquares(w.garden.beds[0], YEAR + 1);
    const { system, user } = buildPrompt(buildAdviceRequest(beds, [{ plantId: 'tomato' }], { ...fillOptions, site: w.garden.site }, 2, today()));
    w.asked = `${system}\n${user}`;
  })
  .on('it holds the free squares and the frost dates', ({ asked, free, garden }) => {
    expect(free).toBe(31);
    expect(asked).toContain(String(free));
    for (const date of [garden.site.lastFrost, garden.site.firstFrost]) expect(asked).toContain(date);
  })
  .on('it holds no notes, no exact address and no device names', ({ asked }) => expect(asked).not.toMatch(/Aunt May|Elm Street|red gate|sensor\.|41\.23|87\.65/))
  .on('Claude answers with {string} and {number} tomatoes', (w, crop, tomatoes) => {
    const beds: FillBed[] = [{ bed: bed(4, 8), sunAt: () => 8 }];
    const req = buildAdviceRequest(beds, [{ plantId: 'tomato' }], fillOptions, 2, today());
    expect(fillCandidates(beds, fillOptions).length).toBeGreaterThan(10);
    w.answer = parseAdvice({ summary: 'Plenty', quantities: [{ id: 'tomato', plants: tomatoes }, { id: crop, plants: 3 }], suggestions: [{ id: crop, plants: 3 }] }, req);
  })
  .on('the dragonfruit is dropped', ({ answer }) => expect(JSON.stringify(answer)).not.toContain('dragonfruit'))
  .on('the tomatoes are kept to a sane number', ({ answer }) => {
    expect(answer.quantities.tomato.plants).toBeGreaterThan(0);
    expect(answer.quantities.tomato.plants).toBeLessThanOrEqual(32);
  })
  .on("the season is simulated with last year's weather", (w) => {
    const days = Array.from({ length: 365 }, (_, i) => {
      const warm = Math.cos(((i - 200) / 365) * 2 * Math.PI);
      return { date: isoDate(addDays(parseIso(`${YEAR - 1}-01-01`), i)), tMaxC: 16 + 14 * warm, tMinC: 6 + 12 * warm, precipMm: i % 5 ? 0 : 12, et0Mm: 3 + 2 * warm, forecast: false };
    });
    const run = (sunHours: number) => simulateSeason(w.garden, { ...w.garden.beds[0], analysis: { sunHours, maxSunHours: 13, dli: sunHours * 4, computedAt: '', source: 'model' } }, days, YEAR - 1, YEAR);
    Object.assign(w, { inSun: run(9), inShade: run(3) });
  })
  .on('every known crop has a harvest date', ({ inSun }) => {
    expect(inSun.crops).toHaveLength(3);
    for (const crop of inSun.crops) expect(crop.maturity, crop.plantId).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  })
  .on('the crops ripen later in the shade than in the sun', ({ inSun, inShade }: Record<string, SeasonSim>) => {
    inSun.crops.forEach((crop, i) => expect(inShade.crops[i].daysToHarvest ?? Infinity).toBeGreaterThan(crop.daysToHarvest!));
  })

  // Seeds
  .on('a plan that needs {string} seed', (w, crop) => void (w.garden = gardenWith(bed(4, 4, [planting(crop, { season: YEAR + 1, plannedOn: `${YEAR + 1}-04-10` })]))))
  .on('a seed box with nothing', (w) => void (w.garden.seeds = []))
  .on('a seed box with a full packet of {word} from now', (w, crop) => void (w.garden.seeds = [seedBox(crop, 0)]))
  .on('a seed box with a full packet of {word} {number} years old', (w, crop, age) => void (w.garden.seeds = [seedBox(crop, age)]))
  .on('the shopping list says {string}', ({ garden }, status) => expect(seedNeeds(garden, YEAR + 1, today()).map((n) => n.status)).toEqual([status]))
  .on('a packet of {word} {number} years old', (w, crop, age) => void (w.packet = seedBox(crop, age)))
  .on('a full packet of {word} from now', (w, crop) => void (w.packet = seedBox(crop, 0)))
  .on('{number} of {number} seeds sprout in a test this month', (w, sprouted, tested) => void (w.packet = { ...w.packet, germination: { date: TODAY, tested, sprouted } }))
  .on('the packet is good to use', ({ packet }) => {
    expect(packetCondition({ ...packet, germination: undefined }, YEAR + 1, today())).toBe('old');
    expect(packetCondition(packet, YEAR + 1, today())).toBe('ok');
  })
  .on('the packet should be replaced', ({ packet }) => expect(packetCondition(packet, YEAR + 1, today())).toBe('replace'))
  .on('I enter a test with {number} of {number} seeds sprouted', (w, sprouted, tested) => void (w.error = germinationError({ date: TODAY, tested, sprouted }, today())))
  .on('the test is refused', ({ error }) => expect(error).toBeTruthy())

  // Harvests
  .on('I picked {number} lb, {number} oz and {number} g of tomatoes this season', (w, lb, oz, g) => {
    w.garden = gardenWith();
    for (const [qty, unit] of [[lb, 'lb'], [oz, 'oz'], [g, 'g']] as const) picked(w.garden, TODAY, 'tomato', qty, unit);
  })
  .on("this season's tomato harvest is {number} lb", ({ garden }, lb) => expect(seasonYields(garden, YEAR).find((y) => y.plantId === 'tomato')?.harvestedLb).toBeCloseTo(lb, 1))
  .on('I picked {number} lb of kale on December 28 and {number} lb of kale on January 4', (w, before, after) => {
    w.garden = gardenWith();
    picked(w.garden, `${YEAR - 1}-12-28`, 'kale', before, 'lb');
    picked(w.garden, `${YEAR}-01-04`, 'kale', after, 'lb');
  })
  .on('the two harvests are counted in different seasons', (w) => {
    w.seasons = [YEAR - 2, YEAR - 1, YEAR, YEAR + 1].map((y) => seasonYields(w.garden, y)[0]?.harvestedLb ?? 0);
    expect(w.seasons.filter(Boolean)).toHaveLength(2);
  })
  .on('all seasons together hold {number} lb', ({ seasons }, lb) => expect(seasons.reduce((a: number, b: number) => a + b)).toBe(lb))
  .on('I picked {number} radishes and {number} bunches of radishes this season', (w, count, bunches) => {
    w.garden = gardenWith();
    picked(w.garden, TODAY, 'radish', count, 'count');
    picked(w.garden, TODAY, 'radish', bunches, 'bunch');
  })
  .on('the harvest shows {number} by count and {number} by the bunch', (w, count, bunches) => {
    [w.picked] = seasonYields(w.garden, YEAR);
    expect(w.picked).toMatchObject({ harvestedCount: count, harvestedBunches: bunches });
    expect(pickedText(w.picked)).toBe(`${count} ct + ${bunches} bunches`);
  })
  .on('neither is added to the pounds', ({ picked: p }) => expect(p.harvestedLb).toBe(0))
  .on('I last weighed kale in ounces', (w) => {
    w.garden = gardenWith();
    picked(w.garden, `${YEAR}-04-01`, 'kale', 1, 'lb');
    picked(w.garden, `${YEAR}-05-01`, 'kale', 10, 'oz');
  })
  .on('I start a harvest entry for {word}', (w, crop) => void (w.unit = usualUnit(w.garden, crop)))
  .on('the unit is {string}', ({ unit }, name) => expect(unit).toBe(name))
  .on('a bed of {number} tomato plants that gave {number} lb', (w, plants, lb) => {
    w.garden = gardenWith(bed(4, 4, Array.from({ length: plants }, (_, i) => growing('tomato', { col: i % 4, row: Math.floor(i / 4) }))));
    picked(w.garden, TODAY, 'tomato', lb, 'lb');
  })
  .on('the season shows both the expected and the picked pounds', ({ garden }) => {
    const [y] = seasonYields(garden, YEAR);
    expect(y).toMatchObject({ plantId: 'tomato', harvestedLb: 20, squares: 4 });
    expect(y.expectedLb).toBeGreaterThan(5);
  });
