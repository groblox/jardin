// A soil probe that stops reporting keeps its last value in Home Assistant. These run the real HA client,
// irrigation controller and agenda against the stand-in Home Assistant (no real valve) and check
// that a stale reading counts as no reading everywhere the server acts on or publishes a bed's moisture.
import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import type { DailyWeather, Garden, WeatherBundle } from '../src/core/model/types.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { checkReading, entityReading, freshValues, staleReadings, STALE_AFTER_HOURS } from '../src/core/water/sensors.ts';
import { computeAgenda } from '../server/agenda/agenda.ts';
import { createNotifier } from '../server/agenda/notifier.ts';
import { publishSensors } from '../server/agenda/publisher.ts';
import { connectHomeAssistant } from '../server/integrations/home-assistant/index.ts';
import { createIrrigation } from '../server/irrigation/irrigation.ts';
import { createJsonFiles } from '../server/storage/files.ts';
import { removeDir, tempDir } from './support/app.ts';
import { createOutside, HA_TOKEN, HA_URL } from './support/outside.ts';

const NOW = Date.parse('2027-06-15T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600000).toISOString();

const dir = tempDir('stale');
afterAll(() => removeDir(dir));
const { clock, ha: fake, fetchFn } = createOutside(NOW);
const files = createJsonFiles(dir);
const ha = await connectHomeAssistant({ config: { supervisorToken: '', url: HA_URL, token: HA_TOKEN }, files, fetchFn, now: clock.now });
const wx = { bundle: null as unknown as WeatherBundle };
const parts = {
  garden: () => garden,
  ha,
  files,
  clock,
  weather: { forecast: async () => wx.bundle, season: async () => { throw new Error('offline'); } },
};
let garden: Garden = { ...sampleGarden(), beds: [] };
const irrigation = await createIrrigation(parts);
const pushover = { configured: () => false, send: async () => {} } as never;
const notifier = await createNotifier({ ...parts, irrigation, pushover });

/** The sensor as HA would report it: `state`, last heard from `age` hours ago. */
const probe = (state: string, age: number) => {
  fake.states.set('sensor.soil', { entity_id: 'sensor.soil', state, attributes: { unit_of_measurement: '%' }, last_reported: hoursAgo(age) });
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
const opened = () => fake.calls.some((c) => c.service === 'switch.turn_on');
const decisionFor = (id: string) => irrigation.state().decisions[id];

beforeEach(async () => {
  // Shut any run left over from the previous test before looking at what this one does.
  for (const run of irrigation.state().active) await irrigation.stop(run.bedId);
  clock.set(NOW);
  fake.states.delete('sensor.soil');
  fake.calls.length = 0;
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
    expect(await ha.read('sensor.soil')).toMatchObject({ value: 22.5, reportedAt: hoursAgo(2) });
    expect(await ha.read('sensor.nothing')).toBeUndefined();
    expect(await ha.read(undefined)).toBeUndefined();
  });
});

describe('automatic watering', () => {
  it('opens the valve on a fresh dry reading', async () => {
    wx.bundle = weather('wet');
    probe(DRY, 0.5);
    const bed = useBed();
    await irrigation.autoTick();
    expect(opened()).toBe(true);
    expect(decisionFor(bed.id)).toMatchObject({ action: 'watered' });
    expect(decisionFor(bed.id).message).not.toMatch(/stale/);
  });

  it('does not open the valve on a stale dry reading by itself, and says why', async () => {
    wx.bundle = weather('wet');
    probe(DRY, STALE);
    const bed = useBed();
    const ev = await irrigation.evaluate(bed);
    expect(ev).toMatchObject({ reading: null, stale: { hours: STALE } });
    expect(ev.sensorFraction).toBeUndefined();
    expect(ev.rec.action).not.toBe('water-now');
    await irrigation.autoTick();
    expect(opened()).toBe(false);
    expect(decisionFor(bed.id)).toMatchObject({ action: 'not-needed' });
    expect(decisionFor(bed.id).message).toMatch(/sensor is stale \(last reported 9 hours ago\), so the water model was used/);
  });

  it('does not let a stale wet reading suppress watering the model calls for', async () => {
    wx.bundle = weather('dry');
    probe(WET, 0.5);
    const fresh = useBed();
    await irrigation.autoTick();
    expect(decisionFor(fresh.id)).toMatchObject({ action: 'not-needed' });
    expect(opened()).toBe(false);

    probe(WET, 72);
    const bed = useBed();
    await irrigation.autoTick();
    expect(opened()).toBe(true);
    expect(decisionFor(bed.id)).toMatchObject({ action: 'watered' });
    expect(decisionFor(bed.id).message).toMatch(/stale \(last reported 3 days ago\)/);
  });

  it('falls back to the model on an unavailable sensor, with no stale note', async () => {
    wx.bundle = weather('wet');
    probe('unavailable', STALE);
    const bed = useBed();
    await irrigation.autoTick();
    expect(opened()).toBe(false);
    expect(decisionFor(bed.id)).toMatchObject({ action: 'not-needed' });
    expect(decisionFor(bed.id).message).not.toMatch(/stale/);
  });
});

describe('agenda, digest and published sensors', () => {
  const waterItem = async (id: string) => (await computeAgenda({ ...parts, irrigation })).items.find((i) => i.category === 'water' && i.bedId === id);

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
    expect((await notifier.sendDigestNow()).message).toContain(bed.name);
    probe(DRY, STALE);
    expect((await notifier.sendDigestNow()).message).not.toContain(`Water ${bed.name}`);
  });

  it('publishes the modelled state when the reading is stale', async () => {
    wx.bundle = weather('wet');
    const bed = useBed();
    const entity = `sensor.jardin_bed_${bed.id}_soil_water`;
    probe(DRY, 0.5);
    await publishSensors(garden, [], ha, irrigation);
    expect(fake.states.get(entity)).toMatchObject({ state: '0', attributes: { recommendation: 'water-now' } });
    probe(DRY, STALE);
    await publishSensors(garden, [], ha, irrigation);
    expect(Number(fake.states.get(entity)!.state)).toBeGreaterThan(80);
    expect(fake.states.get(entity)!.attributes.recommendation).not.toBe('water-now');
  });
});
