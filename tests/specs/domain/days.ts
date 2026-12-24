// What each day asks for: jobs, frost and heat, pests, water, probes, and the daily message.
import { expect } from 'vitest';
import type { DailyWeather } from '../../../src/core/model/types.ts';
import { diseaseRisks } from '../../../src/core/care/diseases.ts';
import { pestRisks } from '../../../src/core/care/pests.ts';
import { notificationTarget } from '../../../src/core/model/links.ts';
import { icsCalendar, taskEvents } from '../../../src/core/planning/ics.ts';
import { gardenTasks, type Task, type TaskKind } from '../../../src/core/planning/tasks.ts';
import { addDays, daysBetween, fToC, isoDate, monthDay, parseIso } from '../../../src/core/shared/util.ts';
import { applyMarks, makeMark } from '../../../src/core/today/agendamarks.ts';
import { agendaDigest, agendaSeasons, buildAgenda, type AgendaItem } from '../../../src/core/today/today.ts';
import { decideWatering } from '../../../src/core/water/autowater.ts';
import { evaluateBed } from '../../../src/core/water/balance.ts';
import { freshValues, type EntityReading } from '../../../src/core/water/sensors.ts';
import { assignPlantingSoilSensor, discoverSoilProbes, type ProbeEntity } from '../../../src/core/water/soilprobes.ts';
import { fetchForecast } from '../../../src/core/weather/weather.ts';
import { asOpenMeteo, syntheticWeather } from '../../../scripts/fake-weather.ts';
import { bed, gardenWith, growing, lowOf, plant, planting, TODAY, today, weather, YEAR } from '../../support/gardens.ts';
import type { Steps, World } from '../steps.ts';

const PROBE = 'sensor.soil_sensor_1_moisture';
const NOW = Date.parse(`${TODAY}T16:00:00Z`);
const INCH = 25.4;
const dayAfter = (n: number) => isoDate(addDays(today(), n));
const job = (w: World, kind: TaskKind): Task => {
  const found = w.jobs.find((t: Task) => t.kind === kind);
  expect(found, `a ${kind} job`).toBeTruthy();
  return found;
};
const items = (w: World): AgendaItem[] => w.items;
const words = (w: World) => items(w).map((i) => `${i.title} ${i.detail ?? ''}`).join('\n');
const forecast = (w: World, day: number, change: Partial<DailyWeather>) => void (w.weather = weather({ [day]: change }));

/** An item for the daily message, as Today would make it. */
const item = (category: AgendaItem['category'], priority: AgendaItem['priority'], title: string, more: Partial<AgendaItem> = {}): AgendaItem => ({ id: `${category}-${title}`, category, priority, title, icon: '•', ...more });
const FROST = item('frost', 0, 'Frost risk tonight');
const DRY = item('water', 1, 'Water Bed 1', { bedId: 'b1' });
const IDEA = item('plan', 3, 'You can sow carrots next month');
const MARKS = { done: ['done', 0], 'snooze 3 days': ['snooze', 3], 'not this year': ['skip', 0] } as const;

/** Hidden until the day before, back on the day. */
function returns(w: World, day: string) {
  expect(applyMarks(items(w), w.marks, isoDate(addDays(parseIso(day), -1)))).toEqual([]);
  expect(applyMarks(items(w), w.marks, day)).toHaveLength(1);
}

export const daySteps = (steps: Steps) => steps
  .on('a bed with {number} tomato plants planned for this season', (w, plants) => {
    let b = bed(4, 4);
    for (let i = 0; i < plants; i++) b = plant(b, 'tomato', i);
    w.garden = gardenWith(b);
  })
  .on("the season's jobs are listed", (w) => void (w.jobs = gardenTasks(w.garden, YEAR)))
  .on('there is a job to start the seeds indoors about {number} weeks before the last frost', (w, weeks) => {
    const before = daysBetween(parseIso(job(w, 'start-indoors').date), monthDay(YEAR, w.garden.site.lastFrost)) / 7;
    expect(Math.abs(before - weeks)).toBeLessThanOrEqual(1.5);
  })
  .on('there is a job to harden the seedlings off before they go out', (w) => {
    expect(job(w, 'harden-off').date > job(w, 'start-indoors').date).toBe(true);
    expect(job(w, 'harden-off').date < job(w, 'transplant').date).toBe(true);
  })
  .on('there is a job to plant them out after the last frost', (w) => {
    expect(job(w, 'transplant').date > `${YEAR}-${w.garden.site.lastFrost}`).toBe(true);
    expect(job(w, 'transplant').plantingIds).toHaveLength(2);
  })
  .on('the jobs are in date order', ({ jobs }) => expect(jobs.map((t: Task) => t.date)).toEqual(jobs.map((t: Task) => t.date).sort()))
  .on('I mark the tomatoes as planted today', (w) => {
    expect(gardenTasks(w.garden, YEAR).find((t) => t.kind === 'transplant')?.done).toBeFalsy();
    for (const p of w.garden.beds[0].plantings) p.plantedOn = TODAY;
    w.jobs = gardenTasks(w.garden, YEAR);
  })
  .on('the job to plant them out is done', (w) => expect(job(w, 'transplant').done).toBe(true))
  .on('I export the season to a calendar file', (w) => {
    w.jobs = gardenTasks(w.garden, YEAR);
    w.events = taskEvents(w.garden, w.jobs);
    w.file = icsCalendar('Garden', w.events, today());
  })
  .on('the file is a valid calendar with one event per job', ({ file, events, jobs }) => {
    const lines: string[] = file.split('\r\n');
    expect([lines[0], lines.filter(Boolean).at(-1)]).toEqual(['BEGIN:VCALENDAR', 'END:VCALENDAR']);
    for (const line of lines) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    const count = (start: string) => lines.filter((l) => l.startsWith(start)).length;
    expect(count('BEGIN:VEVENT')).toBe(events.length);
    expect([count('END:VEVENT'), count('DTSTART;VALUE=DATE:'), new Set(lines.filter((l) => l.startsWith('UID:'))).size]).toEqual(Array(3).fill(events.length));
    // Both tomatoes are planted on one day, so they are one job.
    expect(events.length).toBe(jobs.filter((t: Task) => !t.done).length);
  })

  // Today
  .on("today's list is made", (w) => {
    w.items = buildAgenda({ garden: w.garden, weather: w.weather ?? weather(), events: [], readings: {}, sensorValues: w.values ?? {} });
  })
  .on('{string} in the ground', (w, crop) => void (w.garden = gardenWith(bed(4, 4, [growing(crop)]))))
  .on('crops in the ground that frost would kill', (w) => {
    // A dry bed, a harvest and a job are due as well.
    w.garden = gardenWith(bed(4, 4, [growing('tomato'), growing('basil', { col: 1 }, 90), planting('carrot', { col: 2, plannedOn: TODAY })]));
  })
  .on('a forecast of {number} °F for tonight', (w, f) => forecast(w, 0, lowOf(f)))
  .on('a forecast of {number} °F for tomorrow night', (w, f) => forecast(w, 1, lowOf(f)))
  .on('a forecast of {number} °F for today', (w, f) => forecast(w, 0, { tMaxC: fToC(f) }))
  .on('there is a frost warning', (w) => expect(items(w).some((i) => i.category === 'frost')).toBe(true))
  .on('there is not a frost warning', (w) => expect(items(w).some((i) => i.category === 'frost')).toBe(false))
  .on('the frost warning comes first', (w) => {
    expect(items(w).length).toBeGreaterThan(2);
    expect(items(w)[0]).toMatchObject({ category: 'frost', priority: 0 });
  })
  .on('every item says what to do', (w) => {
    for (const i of items(w)) expect(Boolean(i.detail || i.action), i.title).toBe(true);
  })
  .on('it says to shade the lettuce', (w) => expect(words(w)).toMatch(/Shade-cloth .*lettuce/i))
  .on('a bed with a tomato due to be planted out today', (w) => void (w.garden = gardenWith(bed(4, 4, [planting('tomato', { plannedOn: TODAY })]))))
  .on('it says to wait before planting the tomato out', (w) => {
    expect(words(w)).toMatch(/Wait to plant out Tomato/);
    expect(items(w).some((i) => i.category === 'task' && i.plantId === 'tomato' && /^plant out/i.test(i.title))).toBe(false);
  })
  .on("a job on today's list", (w) => void (w.items = [{ id: 'soiltest' }]))
  .on('I mark it as {string}', (w, how: keyof typeof MARKS) => {
    const [kind, days] = MARKS[how];
    w.marks = { soiltest: makeMark(kind, TODAY, days) };
  })
  .on('it is hidden today', (w) => expect(applyMarks(items(w), w.marks, TODAY)).toEqual([]))
  .on('it returns tomorrow if still due', (w) => returns(w, dayAfter(1)))
  .on('it returns in {number} days', (w, days) => returns(w, dayAfter(days)))
  .on('it returns next January', (w) => returns(w, `${YEAR + 1}-01-01`))
  .on('a garden with crops in the ground now and a plan for next spring', (w) => {
    // In the last days of the year, garlic from this season is in the ground and next spring is planned.
    w.day = parseIso(`${YEAR}-11-20`);
    w.garden = gardenWith(bed(4, 4, [planting('kale', { plantedOn: `${YEAR}-08-20` }), planting('tomato', { col: 1, season: YEAR + 1, plannedOn: `${YEAR + 1}-05-05` })]));
  })
  .on('it covers both this season and next', (w) => expect(agendaSeasons(w.garden, w.day)).toEqual(expect.arrayContaining([YEAR, YEAR + 1])))

  // The daily message
  .on('a day with a frost warning, a dry bed and an idea for next month', (w) => void (w.items = [FROST, DRY, IDEA]))
  .on('the daily message is written', (w) => void (w.digest = agendaDigest(items(w))))
  .on('it counts the urgent things in its title', ({ digest }) => expect(digest.title).toContain('2 things'))
  .on('it leaves the idea out', ({ digest }) => {
    expect(digest.message).toContain(FROST.title);
    expect(digest.message).not.toContain('carrots');
  })
  .on('a message about {text}', (w, subject: string) => void (w.items = { 'one dry bed': [DRY], 'a frost night': [FROST], 'many things': [FROST, DRY] }[subject]))
  .on('tapping it opens {string}', (w, page) => {
    const garden = gardenWith(bed(4, 4, [], { id: 'b1' }));
    expect(notificationTarget(agendaDigest(items(w)).shown, garden).tab).toBe(page);
  })

  // Weather, pests and diseases
  .on('the weather service sends a day without temperatures', (w) => {
    w.sent = asOpenMeteo(syntheticWeather({ today: TODAY }));
    w.gap = w.sent.daily.time.indexOf(dayAfter(3));
    w.sent.daily.temperature_2m_max[w.gap] = w.sent.daily.temperature_2m_min[w.gap] = null;
  })
  .on('the forecast is read', async (w) => {
    const answer = { ok: true, status: 200, json: async () => w.sent };
    w.weather = await fetchForecast(39.95, -75.16, async () => answer, new Date(NOW));
  })
  .on('that day is missing and the other days are there', ({ weather: got, sent, gap }) => {
    expect(got.daily.map((d: DailyWeather) => d.date)).toEqual(sent.daily.time.filter((_: string, i: number) => i !== gap));
  })
  .on('squash in the ground and a warm spring', (w) => void (w.garden = gardenWith(bed(4, 4, [growing('zucchini', {}, 60)]))))
  .on('the pest outlook rises as warmth adds up', ({ garden }) => {
    const spring = (tMaxC: number) => Array.from({ length: 166 }, (_, i): DailyWeather => ({ date: isoDate(addDays(parseIso(`${YEAR}-01-01`), i)), tMaxC, tMinC: tMaxC - 12, precipMm: 0, et0Mm: 3, forecast: false }));
    const risk = (tMaxC: number) => pestRisks(garden, { days: spring(tMaxC), today: TODAY }).filter((r) => r.crops.includes('zucchini'));
    const warmth = (tMaxC: number) => risk(tMaxC)[0].progress!.dd;
    expect(warmth(16)).toBeLessThan(warmth(26));
    const levels = [6, 16, 20, 24, 28].map((t) => risk(t).some((r) => r.level !== 'low'));
    expect(levels[0]).toBe(false);
    expect(levels).toContain(true);
  })
  .on('tomatoes in the ground and three warm wet nights', (w) => {
    w.garden = gardenWith(bed(4, 4, [growing('tomato')]));
    const hours = Array.from({ length: 24 * 7 }, (_, i) => ({ time: `${dayAfter(Math.floor(i / 24) - 5)}T${String(i % 24).padStart(2, '0')}:00`, wet: i < 72 && (i % 24 < 9 || i % 24 > 19) }));
    w.hourly = { time: hours.map((h) => h.time), tempC: hours.map(() => 18), rh: hours.map((h) => (h.wet ? 96 : 60)), precipMm: hours.map((h) => (h.wet ? 1 : 0)) };
  })
  .on('the disease outlook warns about the tomatoes', ({ garden, hourly }) => {
    expect(diseaseRisks(garden, hourly, TODAY)).toContainEqual(expect.objectContaining({ level: 'high', crops: ['tomato'] }));
    expect(diseaseRisks(garden, { ...hourly, rh: hourly.rh.map(() => 60), precipMm: hourly.precipMm.map(() => 0) }, TODAY).filter((r) => r.level === 'high')).toEqual([]);
  })

  // Water. These rules need the garden and the weather, not a running server.
  .on('Jardin is running with my Home Assistant connected', () => {})
  .on('{string} is watered by {string}', (w, _name, valve) => {
    w.bed = bed(4, 8, [growing('tomato')]);
    w.bed.irrigation.valveEntity = valve;
  })
  .on('a dry bed set to water itself between {number} and {number} in the morning', (w, from, to) => {
    Object.assign(w.bed.irrigation, { mode: 'auto', windowStartHour: from, windowEndHour: to, rainSkipIn: 0.25 });
    w.weather = weather();
  })
  .on("it is {number} o'clock with {number} inches of rain on the way", (w, hour, rain) => {
    w.now = Date.parse(`${TODAY}T00:00:00Z`) + (hour + 0.5) * 3600000 - w.weather.utcOffsetSeconds * 1000;
    // Enough to skip for, but not enough on its own to wet the whole root zone again.
    w.weather = weather({ 0: { precipMm: rain * INCH, precipProb: rain ? 100 : 0 } });
  })
  .on('automatic watering decides to {string}', (w, decision) => {
    const { rec } = evaluateBed(w.bed, w.weather, []);
    const got = decideWatering({ irrigation: w.bed.irrigation, rec, weather: w.weather, nowMs: w.now }).action;
    expect({ water: ['water'], wait: ['wait'], skip: ['skipped', 'not-needed'] }[decision as 'water']).toContain(got);
  })
  .on('a bed whose moisture probe last reported {number} hours ago', (w, hours) => {
    const at = new Date(NOW - hours * 3600000).toISOString();
    w.readings = { [PROBE]: { value: 4, reportedAt: at, changedAt: at } } satisfies Record<string, EntityReading>;
  })
  .on('its reading is ignored and the water model decides', (w) => {
    const value = freshValues(w.readings, NOW)[PROBE];
    expect(value).toBeNull();
    const wet = weather(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [-i, { precipMm: 15 }])));
    expect(evaluateBed(w.bed, wet, [], value).rec).toEqual(evaluateBed(w.bed, wet, []).rec);
    // A fresh reading that low would have said to water.
    expect(evaluateBed(w.bed, wet, [], 4).rec.action).toBe('water-now');
  })
  .on('a planted bed after two weeks without rain', (w) => void (w.weather = weather()))
  .on('the bed needs water', (w) => expect(evaluateBed(w.bed, w.weather, []).rec.action).toBe('water-now'))
  .on('an inch of rain falls', (w) => void (w.weather = weather({ [-1]: { precipMm: INCH }, [-2]: { precipMm: INCH } })))
  .on('the bed does not need water', (w) => expect(evaluateBed(w.bed, w.weather, []).rec.action).not.toBe('water-now'))

  // Soil probes
  .on('devices called {string} to {string}, a thermostat and a phone battery', (w, _first, _last) => {
    const at = new Date(NOW).toISOString();
    const entity = (id: string, name: string, more: Partial<ProbeEntity>): ProbeEntity => ({ id, name, state: '40', unit: '%', reportedAt: at, changedAt: at, ...more });
    w.entities = [
      ...[3, 1, 4, 2].map((n) => entity(`sensor.soil_sensor_${n}_moisture`, `Soil Sensor ${n}`, { deviceClass: 'moisture' })),
      entity('sensor.hall_temperature', 'Thermostat', { deviceClass: 'temperature', unit: '°C' }),
      entity('sensor.phone_battery_level', 'Phone battery', { deviceClass: 'battery' }),
    ];
  })
  .on('the {number} soil probes are found, in order', (w, count) => {
    w.probes = discoverSoilProbes(w.entities);
    expect(w.probes.map((p: { label: string }) => p.label)).toEqual(Array.from({ length: count }, (_, i) => `#${i + 1}`));
  })
  .on('the thermostat and the battery are left out', ({ probes }) => expect(probes.every((p: { id: string }) => p.id.includes('soil_sensor'))).toBe(true))
  .on('a probe in a tomato', (w) => {
    w.garden = gardenWith(bed(4, 4, [growing('tomato', { id: 'tomato' }), growing('pepper', { id: 'pepper', col: 1 })]));
    w.garden = assignPlantingSoilSensor(w.garden, w.garden.beds[0].id, 'tomato', PROBE);
  })
  .on('I put the same probe in a pepper', (w) => void (w.garden = assignPlantingSoilSensor(w.garden, w.garden.beds[0].id, 'pepper', PROBE)))
  .on('the pepper has the probe and the tomato does not', ({ garden }) => {
    expect(garden.beds[0].plantings.map((p: { soilSensorEntity?: string }) => p.soilSensorEntity)).toEqual([undefined, PROBE]);
  })
  .on('a probe in a tomato that reads {number} percent', (w, value) => {
    w.garden = gardenWith(bed(4, 4, [growing('tomato', { soilSensorEntity: PROBE })]));
    w.values = { [PROBE]: value };
  })
  .on('it says to water the tomato', (w) => expect(items(w)).toContainEqual(expect.objectContaining({ category: 'water', title: expect.stringMatching(/tomato/i) })));
