// A soil probe that stops reporting keeps its last value in Home Assistant. These run the real HA client,
// irrigation controller and agenda against a stubbed `fetch` (no Home Assistant, no real valve) and check
// that a stale reading counts as no reading everywhere the server acts on or publishes a bed's moisture.
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DailyWeather, Garden, WeatherBundle } from '../src/core/types.ts';
import { checkReading, entityReading, freshValues, staleReadings, STALE_AFTER_HOURS } from '../src/core/sensors.ts';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'jardin-stale-'));
process.env.HA_URL = 'http://ha.test';
process.env.HA_TOKEN = 'test-token';
delete process.env.SUPERVISOR_TOKEN;

const NOW = Date.parse('2027-06-15T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600000).toISOString();

const wx = vi.hoisted(() => ({ bundle: null as unknown }));
vi.mock('../server/weather.ts', () => ({
  getForecast: async () => wx.bundle,
  getSeasonWeather: async () => { throw new Error('offline'); },
}));

/** What the stubbed Home Assistant holds for the bed's moisture sensor, and what Jardin sent to it. */
const fake = { sensor: null as null | Record<string, unknown>, services: [] as string[], published: {} as Record<string, any> };
vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
  const path = url.replace('http://ha.test/api', '');
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  if (path === '/states/sensor.soil') return fake.sensor ? reply(fake.sensor) : reply({}, 404);
  if (path.startsWith('/services/')) {
    fake.services.push(path.slice('/services/'.length));
    return reply([]);
  }
  if (path.startsWith('/states/') && init.method === 'POST') {
    fake.published[path.slice('/states/'.length)] = JSON.parse(String(init.body));
    return reply({});
  }
  return reply({}, 404);
});

const { loadHaConfig, readSensor } = await import('../server/ha.ts');
const irr = await import('../server/irrigation.ts');
const agenda = await import('../server/agenda.ts');
const { newBed, sampleGarden } = await import('../src/core/defaults.ts');

/** The sensor as HA would report it: `state`, last heard from `age` hours ago. */
const probe = (state: string, age: number) => {
  fake.sensor = { entity_id: 'sensor.soil', state, attributes: { unit_of_measurement: '%' }, last_changed: hoursAgo(age + 1), last_reported: hoursAgo(age) };
};
// With the default calibration these two read as bone dry and fully wet.
const base = newBed().irrigation;
const DRY = String(base.sensorDry);
const WET = String(base.sensorWet);
const STALE = STALE_AFTER_HOURS + 3;

/** Weather in which the model on its own says the bed is full ('wet') or needs water now ('dry'). */
function weather(model: 'wet' | 'dry'): WeatherBundle {
  const daily: DailyWeather[] = [];
  for (let i = -20; i <= 5; i++) {
    const date = new Date(NOW + i * 86400000).toISOString().slice(0, 10);
    const precipMm = model === 'wet' && i < 0 ? 30 : 0;
    const et0Mm = model === 'dry' ? 7 : i < 0 ? 1 : 0.1;
    daily.push({ date, tMaxC: 28, tMinC: 18, precipMm, et0Mm, forecast: i > 0 });
  }
  return { lat: 0, lon: 0, timezone: 'UTC', utcOffsetSeconds: 0, today: '2027-06-15', daily, fetchedAt: hoursAgo(0) };
}

let bedNo = 0;
let garden: Garden;
/** A fresh bed each time (automatic watering decides once per bed per day), planted so it uses water. */
function useBed() {
  const id = `s${++bedNo}`;
  const bed = newBed({
    id,
    name: `Bed ${id}`,
    plantings: [{ id: `p${id}`, plantId: 'tomato', col: 0, row: 0, season: 2027, method: 'transplant', plantedOn: '2027-05-01' }],
    irrigation: { ...base, mode: 'auto', valveEntity: `switch.${id}`, moistureEntity: 'sensor.soil', windowStartHour: 0, windowEndHour: 24 },
  });
  garden = { ...sampleGarden(), beds: [bed], sensors: [], agendaMarks: {} };
  return bed;
}
const opened = () => fake.services.includes('switch/turn_on');
const decisionFor = (id: string) => irr.irrigationState().decisions[id];

beforeAll(async () => {
  vi.useFakeTimers({ now: NOW });
  await loadHaConfig();
  useBed();
  garden.beds = [];
  await irr.initIrrigation(() => garden);
  await agenda.initAgenda(() => garden);
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  // Shut any run left over from the previous test before looking at what this one does.
  for (const run of irr.irrigationState().active) await irr.stopRun(run.bedId);
  vi.setSystemTime(NOW);
  fake.sensor = null;
  fake.services = [];
  fake.published = {};
});

describe('shared freshness rule for one reading', () => {
  it('keeps a fresh value and drops a stale one, saying how old it is', () => {
    expect(checkReading({ value: 22, reportedAt: hoursAgo(1) }, NOW)).toEqual({ value: 22 });
    const old = checkReading({ value: 22, reportedAt: hoursAgo(STALE) }, NOW);
    expect(old.value).toBeNull();
    expect(old.stale).toMatchObject({ kind: 'stale', since: hoursAgo(STALE), hours: STALE });
  });

  it('treats unavailable and missing as no reading, not as stale', () => {
    expect(checkReading(entityReading({ state: 'unavailable', last_reported: hoursAgo(STALE) }), NOW)).toEqual({ value: null });
    expect(checkReading(undefined, NOW)).toEqual({ value: null });
  });

  it('prefers last_reported, so a steady value from a live probe is not stale', () => {
    const r = entityReading({ state: '22', last_changed: hoursAgo(48), last_updated: hoursAgo(48), last_reported: hoursAgo(0.2) });
    expect(checkReading(r, NOW).value).toBe(22);
    expect(checkReading(entityReading({ state: '22', last_changed: hoursAgo(48), last_updated: hoursAgo(48) }), NOW).value).toBeNull();
  });

  it('splits a set of readings the way the page does', () => {
    const raw = { a: { value: 10, reportedAt: hoursAgo(STALE) }, b: { value: 11, reportedAt: hoursAgo(1) }, c: { value: null } };
    expect(freshValues(raw, NOW)).toEqual({ a: null, b: 11, c: null });
    expect(Object.keys(staleReadings(raw, NOW))).toEqual(['a']);
  });

  it('reads the timestamps from Home Assistant', async () => {
    probe('22.5', 2);
    expect(await readSensor('sensor.soil')).toMatchObject({ value: 22.5, reportedAt: hoursAgo(2) });
    expect(await readSensor('sensor.nothing')).toBeUndefined();
    expect(await readSensor(undefined)).toBeUndefined();
  });
});

describe('automatic watering', () => {
  it('opens the valve on a fresh dry reading', async () => {
    wx.bundle = weather('wet');
    probe(DRY, 0.5);
    const bed = useBed();
    await irr.autoTick();
    expect(opened()).toBe(true);
    expect(decisionFor(bed.id)).toMatchObject({ action: 'watered' });
    expect(decisionFor(bed.id).message).not.toMatch(/stale/);
  });

  it('does not open the valve on a stale dry reading by itself, and says why', async () => {
    wx.bundle = weather('wet');
    probe(DRY, STALE);
    const bed = useBed();
    const ev = await irr.evaluate(bed);
    expect(ev).toMatchObject({ reading: null, stale: { hours: STALE } });
    expect(ev.sensorFraction).toBeUndefined();
    expect(ev.rec.action).not.toBe('water-now');
    await irr.autoTick();
    expect(opened()).toBe(false);
    expect(decisionFor(bed.id)).toMatchObject({ action: 'not-needed' });
    expect(decisionFor(bed.id).message).toMatch(/sensor is stale \(last reported 9 hours ago\), so the water model was used/);
  });

  it('does not let a stale wet reading suppress watering the model calls for', async () => {
    wx.bundle = weather('dry');
    probe(WET, 0.5);
    const fresh = useBed();
    await irr.autoTick();
    expect(decisionFor(fresh.id)).toMatchObject({ action: 'not-needed' });
    expect(opened()).toBe(false);

    probe(WET, 72);
    const bed = useBed();
    await irr.autoTick();
    expect(opened()).toBe(true);
    expect(decisionFor(bed.id)).toMatchObject({ action: 'watered' });
    expect(decisionFor(bed.id).message).toMatch(/stale \(last reported 3 days ago\)/);
  });

  it('falls back to the model on an unavailable sensor, with no stale note', async () => {
    wx.bundle = weather('wet');
    probe('unavailable', STALE);
    const bed = useBed();
    await irr.autoTick();
    expect(opened()).toBe(false);
    expect(decisionFor(bed.id)).toMatchObject({ action: 'not-needed' });
    expect(decisionFor(bed.id).message).not.toMatch(/stale/);
  });
});

describe('agenda, digest and published sensors', () => {
  const waterItem = async (id: string) => (await agenda.computeAgenda()).items.find((i) => i.category === 'water' && i.bedId === id);

  it('raises a watering item for a fresh dry reading only', async () => {
    wx.bundle = weather('wet');
    const bed = useBed();
    probe(DRY, 0.5);
    expect(await waterItem(bed.id)).toBeDefined();
    probe(DRY, STALE);
    expect(await waterItem(bed.id)).toBeUndefined();
    probe('unavailable', 0.5);
    expect(await waterItem(bed.id)).toBeUndefined();
  });

  it('keeps the watering item when a stale wet reading would have hidden it', async () => {
    wx.bundle = weather('dry');
    const bed = useBed();
    probe(WET, 0.5);
    expect(await waterItem(bed.id)).toBeUndefined();
    probe(WET, STALE);
    expect(await waterItem(bed.id)).toBeDefined();
  });

  it('leaves a stale dry bed out of the digest', async () => {
    wx.bundle = weather('wet');
    const bed = useBed();
    probe(DRY, 0.5);
    expect((await agenda.sendDigestNow()).message).toContain(bed.name);
    probe(DRY, STALE);
    expect((await agenda.sendDigestNow()).message).not.toContain(`Water ${bed.name}`);
  });

  it('publishes the modelled state when the reading is stale', async () => {
    wx.bundle = weather('wet');
    const bed = useBed();
    const entity = `sensor.jardin_bed_${bed.id}_soil_water`;
    probe(DRY, 0.5);
    await agenda.publish(garden, []);
    expect(fake.published[entity]).toMatchObject({ state: '0', attributes: { recommendation: 'water-now' } });
    probe(DRY, STALE);
    await agenda.publish(garden, []);
    expect(Number(fake.published[entity].state)).toBeGreaterThan(80);
    expect(fake.published[entity].attributes.recommendation).not.toBe('water-now');
  });
});
