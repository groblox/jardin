// Numbered soil probes (#1–#8): finding them in Home Assistant, putting one in a planting, and the dry alert.
import { describe, it, expect } from 'vitest';
import { assignPlantingSoilSensor, discoverSoilProbes, isSoilMoistureEntity, plantingProbeAlerts, plantingProbeIds, probeDryBelow, probeHolders, probeLabel, probeNumberFrom, type ProbeEntity } from '../src/core/water/soilprobes.ts';
import { buildAgenda } from '../src/core/today/today.ts';
import { freshValues, setProbeDryBelow, type EntityReading } from '../src/core/water/sensors.ts';
import { migrateGarden } from '../src/core/gardenfile/migrate.ts';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { copySeasonPlan } from '../src/core/planning/succession.ts';
import type { DailyWeather, Garden, WeatherBundle } from '../src/core/model/types.ts';
import { addDays, isoDate } from '../src/core/shared/util.ts';

const NOW = Date.parse('2027-06-15T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600000).toISOString();
const ent = (id: string, name: string, state = '40', over: Partial<ProbeEntity> = {}): ProbeEntity => ({ id, name, state, unit: '%', deviceClass: 'moisture', reportedAt: hoursAgo(0.2), changedAt: hoursAgo(1), ...over });

describe('probe numbers', () => {
  it.each([
    ['Soil Sensor 2', 2],
    ['Moisture #2', 2],
    ['Soil Sensor #07', 7],
    ['Garden Soil 02 Moisture', 2],
    ['soil_moisture_3', 3],
    ['garden_soil_04_moisture', 4],
    ['Probe 8', 8],
    ['Bed 1 soil moisture', null], // a bed number, not a probe number
    ['Garden soil moisture', null],
    ['esp32 soil moisture', null],
    ['Soil Sensor 2024', null],
  ])('%s → %s', (text, n) => expect(probeNumberFrom(text)).toBe(n));
});

describe('which entities are soil probes', () => {
  it('takes moisture sensors and soil-moisture-named percentages', () => {
    expect(isSoilMoistureEntity(ent('sensor.a', 'A'))).toBe(true);
    expect(isSoilMoistureEntity(ent('sensor.garden_soil_moisture_2', 'Garden soil moisture 2', '33', { deviceClass: undefined }))).toBe(true);
    expect(isSoilMoistureEntity(ent('sensor.plain_moisture_sensor', 'Moisture sensor', '33', { deviceClass: undefined }))).toBe(true);
  });
  it('keeps an unavailable probe in the list', () => {
    expect(isSoilMoistureEntity(ent('sensor.soil_sensor_3', 'Soil Sensor 3', 'unavailable', { unit: undefined }))).toBe(true);
    expect(isSoilMoistureEntity(ent('sensor.soil_sensor_3', 'Soil Sensor 3', 'unknown', { unit: undefined, deviceClass: undefined }))).toBe(true);
  });
  it('leaves out leak detectors, other humidity, helpers and other domains', () => {
    expect(isSoilMoistureEntity({ ...ent('binary_sensor.soil_moisture_1', 'Soil moisture 1', 'on'), deviceClass: 'moisture' })).toBe(false);
    expect(isSoilMoistureEntity(ent('sensor.basement_leak', 'Basement water leak'))).toBe(false);
    expect(isSoilMoistureEntity(ent('sensor.washer_moisture', 'Washer moisture'))).toBe(false);
    expect(isSoilMoistureEntity(ent('sensor.bathroom_humidity', 'Bathroom humidity', '55', { deviceClass: 'humidity' }))).toBe(false);
    expect(isSoilMoistureEntity(ent('sensor.soil_moisture_1_battery', 'Soil Sensor 1 battery', '80', { deviceClass: 'battery' }))).toBe(false);
    expect(isSoilMoistureEntity(ent('sensor.soil_sensor_1_24h_average', 'Soil Sensor 1 24h average', '41', { deviceClass: undefined }))).toBe(false);
    expect(isSoilMoistureEntity(ent('sensor.office_temperature', 'Office temperature', '21', { deviceClass: undefined, unit: '°C' }))).toBe(false);
    expect(isSoilMoistureEntity(ent('sensor.lounge_moisture', 'Lounge moisture', '25', { deviceClass: undefined, unit: 'g' }))).toBe(false);
  });
  it('keeps a garden or soil probe even with a leak-ish word elsewhere in the name', () => {
    expect(isSoilMoistureEntity(ent('sensor.bed_sump_soil', 'Sump garden bed moisture'))).toBe(true);
  });
});

describe('discoverSoilProbes: #1–#8', () => {
  const eight = Array.from({ length: 8 }, (_, i) => ent(`sensor.soil_sensor_${i + 1}_moisture`, `Soil Sensor ${i + 1}`, String(20 + i)));
  it('numbers eight probes 1–8 in order, whatever order HA lists them in', () => {
    const probes = discoverSoilProbes([...eight].reverse().concat([ent('sensor.office_temp', 'Office', '20', { deviceClass: 'temperature', unit: '°C' })]));
    expect(probes.map((p) => p.label)).toEqual(['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8']);
    expect(probes[1]).toMatchObject({ id: 'sensor.soil_sensor_2_moisture', name: 'Soil Sensor 2', named: true });
    expect(probes[1].reading.value).toBe(21);
  });
  it('sorts naturally: #2 before #10', () => {
    const probes = discoverSoilProbes([ent('sensor.p10', 'Soil Sensor 10'), ent('sensor.p2', 'Soil Sensor 2'), ent('sensor.p1', 'Soil Sensor 1')]);
    expect(probes.map((p) => p.number)).toEqual([1, 2, 10]);
  });
  it('reads the number from the entity id when the name has none', () => {
    const probes = discoverSoilProbes([ent('sensor.soil_moisture_5', 'Tomato corner'), ent('sensor.garden_soil_02_moisture', 'Back fence')]);
    expect(probes.map((p) => [p.label, p.id])).toEqual([['#2', 'sensor.garden_soil_02_moisture'], ['#5', 'sensor.soil_moisture_5']]);
  });
  it('hands unnumbered probes the next numbers, alphabetically, after the numbered ones', () => {
    const probes = discoverSoilProbes([ent('sensor.zeta', 'Zeta bed moisture'), ent('sensor.alpha', 'Alpha bed moisture'), ent('sensor.s2', 'Soil Sensor 2'), ent('sensor.s1', 'Soil Sensor 1')]);
    expect(probes.map((p) => [p.label, p.name, p.named])).toEqual([
      ['#1', 'Soil Sensor 1', true], ['#2', 'Soil Sensor 2', true], ['#3', 'Alpha bed moisture', false], ['#4', 'Zeta bed moisture', false],
    ]);
  });
  it('numbers all probes when none has a number', () => {
    const probes = discoverSoilProbes([ent('sensor.b', 'Bravo'), ent('sensor.a', 'Alpha')]);
    expect(probes.map((p) => [p.label, p.name])).toEqual([['#1', 'Alpha'], ['#2', 'Bravo']]);
  });
  it('gives a duplicate number to the first only, so every number is unique', () => {
    const probes = discoverSoilProbes([ent('sensor.b_soil_2', 'Soil Sensor 2'), ent('sensor.a_soil_2', 'Soil Sensor 2'), ent('sensor.c', 'Soil Sensor 3')]);
    expect(probes.map((p) => p.number)).toEqual([2, 3, 4]);
    expect(new Set(probes.map((p) => p.number)).size).toBe(3);
    expect(probes[0].id).toBe('sensor.a_soil_2');
  });
  it('keeps an unavailable probe and an old one, with their readings', () => {
    const probes = discoverSoilProbes([ent('sensor.s7', 'Soil Sensor 7', '31', { reportedAt: hoursAgo(8) }), ent('sensor.s8', 'Soil Sensor 8', 'unavailable', { unit: undefined })]);
    expect(probes.map((p) => p.label)).toEqual(['#7', '#8']);
    expect(probes[1].reading.value).toBeNull();
    expect(probes[0].reading.reportedAt).toBe(hoursAgo(8));
  });
  it('labels a probe entity even when discovery has not run', () => {
    expect(probeLabel('sensor.soil_moisture_6')).toBe('#6');
    expect(probeLabel('sensor.back_fence_probe')).toBe('back_fence_probe');
    expect(probeLabel('sensor.x', discoverSoilProbes([ent('sensor.x', 'Soil Sensor 4')]))).toBe('#4');
  });
});

/** Two beds: Bed 1 with basil + tomato, Bed 2 with a pepper. All planted by the test date. */
function garden(): Garden {
  const g = sampleGarden(new Date(2027, 4, 1));
  g.beds = [
    newBed({ id: 'b1', name: 'Bed 1', widthFt: 4, lengthFt: 4, plantings: [
      { id: 'basil', plantId: 'basil', col: 0, row: 0, method: 'transplant', season: 2027, plantedOn: '2027-05-10' },
      { id: 'tom', plantId: 'tomato', col: 1, row: 0, method: 'transplant', season: 2027, plantedOn: '2027-05-10' },
    ] }),
    newBed({ id: 'b2', name: 'Bed 2', widthFt: 4, lengthFt: 4, plantings: [
      { id: 'pep', plantId: 'pepper', col: 0, row: 0, method: 'transplant', season: 2027, plantedOn: '2027-05-12' },
    ] }),
  ];
  return g;
}
const probeOf = (g: Garden, bed: string, pl: string) => g.beds.find((b) => b.id === bed)!.plantings.find((p) => p.id === pl)!.soilSensorEntity;

describe('assignPlantingSoilSensor', () => {
  it('puts a probe on a planting and takes it off', () => {
    const g1 = assignPlantingSoilSensor(garden(), 'b1', 'tom', 'sensor.s2');
    expect(probeOf(g1, 'b1', 'tom')).toBe('sensor.s2');
    const g2 = assignPlantingSoilSensor(g1, 'b1', 'tom', null);
    expect('soilSensorEntity' in g2.beds[0].plantings[1]).toBe(false);
  });
  it('moves a probe: assigning #2 to the tomato clears it from the basil, even in another bed', () => {
    let g = assignPlantingSoilSensor(garden(), 'b1', 'basil', 'sensor.s2');
    g = assignPlantingSoilSensor(g, 'b1', 'tom', 'sensor.s2');
    expect(probeOf(g, 'b1', 'tom')).toBe('sensor.s2');
    expect('soilSensorEntity' in g.beds[0].plantings[0]).toBe(false);
    g = assignPlantingSoilSensor(g, 'b2', 'pep', 'sensor.s2');
    expect(probeOf(g, 'b2', 'pep')).toBe('sensor.s2');
    expect(probeOf(g, 'b1', 'tom')).toBeUndefined();
    expect([...probeHolders(g).keys()]).toEqual(['sensor.s2']);
  });
  it('replaces a planting’s own probe, and leaves other probes alone', () => {
    let g = assignPlantingSoilSensor(garden(), 'b1', 'basil', 'sensor.s1');
    g = assignPlantingSoilSensor(g, 'b1', 'tom', 'sensor.s2');
    g = assignPlantingSoilSensor(g, 'b1', 'tom', 'sensor.s3');
    expect(probeOf(g, 'b1', 'basil')).toBe('sensor.s1');
    expect(probeOf(g, 'b1', 'tom')).toBe('sensor.s3');
  });
  it('returns the same garden when nothing changes', () => {
    const g = assignPlantingSoilSensor(garden(), 'b1', 'tom', 'sensor.s2');
    expect(assignPlantingSoilSensor(g, 'b1', 'tom', 'sensor.s2')).toBe(g);
    expect(assignPlantingSoilSensor(g, 'b1', 'basil', null)).toBe(g);
    expect(assignPlantingSoilSensor(g, 'nope', 'tom', 'sensor.s9')).toBe(g);
  });
  it('does not change the garden it was given', () => {
    const g = garden();
    assignPlantingSoilSensor(g, 'b1', 'tom', 'sensor.s2');
    expect(probeOf(g, 'b1', 'tom')).toBeUndefined();
  });
  it('lists the probes in use, and who holds each', () => {
    const g = assignPlantingSoilSensor(assignPlantingSoilSensor(garden(), 'b1', 'tom', 'sensor.s2'), 'b2', 'pep', 'sensor.s5');
    expect(plantingProbeIds(g).sort()).toEqual(['sensor.s2', 'sensor.s5']);
    expect(probeHolders(g).get('sensor.s2')).toMatchObject({ text: 'Bed 1 · Tomato', live: true, plantingId: 'tom' });
  });
});

describe('migrateGarden and the probe field', () => {
  const today = new Date(2027, 5, 15);
  it('leaves a garden with no probes exactly as it was', () => {
    const g = garden();
    const m = migrateGarden(g, today);
    expect(m.beds[0].plantings.every((p) => !('soilSensorEntity' in p))).toBe(true);
    expect(m.beds[0].plantings[0]).toBe(g.beds[0].plantings[0]);
  });
  it('trims a probe id and drops empty or non-string ones', () => {
    const g = garden();
    const [a, b] = g.beds[0].plantings;
    (a as any).soilSensorEntity = '  sensor.soil_sensor_2  ';
    (b as any).soilSensorEntity = '   ';
    (g.beds[1].plantings[0] as any).soilSensorEntity = 42;
    const m = migrateGarden(g, today);
    expect(m.beds[0].plantings[0].soilSensorEntity).toBe('sensor.soil_sensor_2');
    expect('soilSensorEntity' in m.beds[0].plantings[1]).toBe(false);
    expect('soilSensorEntity' in m.beds[1].plantings[0]).toBe(false);
  });
  it('keeps a clean probe id and survives a JSON round trip', () => {
    const g = assignPlantingSoilSensor(garden(), 'b1', 'tom', 'sensor.s2');
    const back = migrateGarden(JSON.parse(JSON.stringify(g)), today);
    expect(probeOf(back, 'b1', 'tom')).toBe('sensor.s2');
  });
  it('keeps the bed-level moisture sensor and linked sensors working', () => {
    const g = garden();
    g.beds[0].irrigation.moistureEntity = 'sensor.bed_one';
    g.sensors = [{ id: 'sns_a', name: 'A', moisture: 'sensor.a', dryBelow: 25 }];
    const m = migrateGarden(g, today);
    expect(m.beds[0].irrigation.moistureEntity).toBe('sensor.bed_one');
    expect(m.sensors).toEqual(g.sensors);
  });
});

describe('migrateGarden and per-probe dry levels', () => {
  const today = new Date(2027, 5, 15);
  it('brings an older garden file up with its linked levels intact and no new ones', () => {
    const old = JSON.parse(JSON.stringify(garden()));
    delete old.seeds;
    for (const b of old.beds) delete b.soilTests;
    for (const b of old.beds) for (const p of b.plantings) delete p.season;
    old.beds[0].plantings[1].soilSensorEntity = 'sensor.soil_sensor_2';
    old.sensors = [{ id: 'sns_a', name: 'A', moisture: 'sensor.a_moisture', dryBelow: 25 }];
    const m = migrateGarden(old, today);
    expect('probeDryBelow' in m).toBe(false);
    expect(probeDryBelow(m, 'sensor.soil_sensor_2')).toBe(30);
    expect(probeDryBelow(m, 'sensor.a_moisture')).toBe(25);
  });
  it('keeps levels, 0 included, through a JSON round trip', () => {
    const g = setProbeDryBelow(setProbeDryBelow(garden(), 'sensor.soil_sensor_2', 0), 'sensor.s3', 45);
    const m = migrateGarden(JSON.parse(JSON.stringify(g)), today);
    expect(m.probeDryBelow).toEqual({ 'sensor.soil_sensor_2': 0, 'sensor.s3': 45 });
    expect(migrateGarden(m, today)).toEqual(m);
  });
  it('drops junk and keeps levels in range', () => {
    const g = { ...garden(), probeDryBelow: { ' sensor.a ': 33.6, 'sensor.b': '40', 'sensor.c': null, 'sensor.d': 250, 'sensor.e': -5, ' ': 20 } as any };
    expect(migrateGarden(g, today).probeDryBelow).toEqual({ 'sensor.a': 34, 'sensor.d': 100, 'sensor.e': 0 });
    for (const bad of [null, [], 'x', {}]) expect('probeDryBelow' in migrateGarden({ ...garden(), probeDryBelow: bad as any }, today)).toBe(false);
  });
});

describe('a probe stays with its physical planting', () => {
  it('is not copied when a season plan is copied', () => {
    const g = assignPlantingSoilSensor(garden(), 'b1', 'tom', 'sensor.s2');
    const res = copySeasonPlan(g.beds[0], g.site, 2027, 2028, (() => { let n = 0; return () => `n${++n}`; })());
    expect(res.plantings.length).toBeGreaterThan(0);
    expect(res.plantings.every((p) => !('soilSensorEntity' in p))).toBe(true);
    const after = { ...g, beds: [{ ...g.beds[0], plantings: [...g.beds[0].plantings, ...res.plantings] }, g.beds[1]] };
    expect([...probeHolders(after).values()].map((h) => h.plantingId)).toEqual(['tom']);
  });
});

describe('dry alerts on a planting', () => {
  const today = '2027-06-15';
  function weather(): WeatherBundle {
    const start = addDays(new Date(today + 'T12:00:00'), -30);
    const daily: DailyWeather[] = Array.from({ length: 46 }, (_, i) => ({ date: isoDate(addDays(start, i)), tMaxC: 24, tMinC: 14, precipMm: 0, et0Mm: 4, forecast: i > 30 }));
    return { lat: 40, lon: -75, timezone: 'UTC', utcOffsetSeconds: 0, today, daily, fetchedAt: '' };
  }
  const probes = discoverSoilProbes([ent('sensor.soil_sensor_2_moisture', 'Soil Sensor 2')]);
  const gardenWithProbe = () => {
    const g = assignPlantingSoilSensor(garden(), 'b1', 'tom', 'sensor.soil_sensor_2_moisture');
    for (const b of g.beds) b.irrigation.mode = 'off'; // only the probe can raise a watering item
    return g;
  };
  const agenda = (g: Garden, readings: Record<string, EntityReading>) =>
    buildAgenda({ garden: g, weather: weather(), events: [], readings: {}, sensorValues: freshValues(readings, NOW), soilProbes: probes });
  const reading = (value: number | null, reportedHoursAgo = 0.2): EntityReading => ({ value, unit: '%', reportedAt: hoursAgo(reportedHoursAgo), changedAt: hoursAgo(reportedHoursAgo) });
  const probeItem = (items: ReturnType<typeof agenda>) => items.find((i) => i.id.startsWith('dry-planting-'));

  it('raises a planting-specific item for a fresh low reading', () => {
    const item = probeItem(agenda(gardenWithProbe(), { 'sensor.soil_sensor_2_moisture': reading(22) }))!;
    expect(item.title).toBe('Water Tomato (Bed 1 · Sensor #2 — 22%)');
    expect(item).toMatchObject({ category: 'water', priority: 1, bedId: 'b1', plantingIds: ['tom'], plantId: 'tomato' });
    expect(item.detail).toMatch(/30%/);
  });
  it('says nothing for a reading that is wet enough', () => {
    expect(probeItem(agenda(gardenWithProbe(), { 'sensor.soil_sensor_2_moisture': reading(45) }))).toBeUndefined();
    expect(probeItem(agenda(gardenWithProbe(), { 'sensor.soil_sensor_2_moisture': reading(30) }))).toBeUndefined();
  });
  it('never raises one from a stale reading (6 h or more)', () => {
    expect(probeItem(agenda(gardenWithProbe(), { 'sensor.soil_sensor_2_moisture': reading(10, 6) }))).toBeUndefined();
    expect(probeItem(agenda(gardenWithProbe(), { 'sensor.soil_sensor_2_moisture': reading(10, 30) }))).toBeUndefined();
    expect(probeItem(agenda(gardenWithProbe(), { 'sensor.soil_sensor_2_moisture': reading(10, 5.9) }))).toBeDefined();
  });
  it('never raises one from an unavailable or missing probe', () => {
    expect(probeItem(agenda(gardenWithProbe(), { 'sensor.soil_sensor_2_moisture': reading(null) }))).toBeUndefined();
    expect(probeItem(agenda(gardenWithProbe(), {}))).toBeUndefined();
  });
  it('skips a planting that is not in the ground yet, or is pulled', () => {
    const g = gardenWithProbe();
    const tom = g.beds[0].plantings.find((p) => p.id === 'tom')!;
    tom.removedOn = '2027-06-01';
    expect(probeItem(agenda(g, { 'sensor.soil_sensor_2_moisture': reading(10) }))).toBeUndefined();
    delete tom.removedOn;
    tom.plantedOn = '2027-07-01';
    expect(probeItem(agenda(g, { 'sensor.soil_sensor_2_moisture': reading(10) }))).toBeUndefined();
  });
  it('follows the probe when it moves', () => {
    let g = gardenWithProbe();
    g = assignPlantingSoilSensor(g, 'b2', 'pep', 'sensor.soil_sensor_2_moisture');
    const item = probeItem(agenda(g, { 'sensor.soil_sensor_2_moisture': reading(12) }))!;
    expect(item.title).toBe('Water Pepper (Bed 2 · Sensor #2 — 12%)');
    expect(agenda(g, { 'sensor.soil_sensor_2_moisture': reading(12) }).filter((i) => i.id.startsWith('dry-planting-'))).toHaveLength(1);
  });
  it('uses a linked sensor’s own dry level for the same probe, and replaces its duplicate alert', () => {
    const g = gardenWithProbe();
    g.sensors = [{ id: 'sns_2', name: 'Soil Sensor 2', moisture: 'sensor.soil_sensor_2_moisture', dryBelow: 40 }];
    const items = agenda(g, { 'sensor.soil_sensor_2_moisture': reading(35) });
    expect(probeItem(items)?.detail).toMatch(/40%/);
    expect(items.some((i) => i.id === 'dry-sns_2')).toBe(false);
  });
  it('leaves a linked sensor’s own alert alone when no planting holds that probe', () => {
    const g = garden();
    for (const b of g.beds) b.irrigation.mode = 'off';
    g.sensors = [{ id: 'sns_2', name: 'Soil Sensor 2', moisture: 'sensor.soil_sensor_2_moisture', dryBelow: 40 }];
    const items = agenda(g, { 'sensor.soil_sensor_2_moisture': reading(35) });
    expect(items.some((i) => i.id === 'dry-sns_2')).toBe(true);
    expect(probeItem(items)).toBeUndefined();
  });
  // `sensor.soil_sensor_2` isn't `<device>_<kind>`, so it can't be linked: its level lives on the probe.
  const unlinked = 'sensor.soil_sensor_2';
  const gardenUnlinked = () => {
    const g = assignPlantingSoilSensor(garden(), 'b1', 'tom', unlinked);
    for (const b of g.beds) b.irrigation.mode = 'off';
    return g;
  };
  it('alerts an unlinked probe at 30% until a level is set, then at that level', () => {
    expect(probeDryBelow(gardenUnlinked(), unlinked)).toBe(30);
    expect(probeItem(agenda(gardenUnlinked(), { [unlinked]: reading(29) }))?.detail).toMatch(/30%/);
    const g = setProbeDryBelow(gardenUnlinked(), unlinked, 45);
    expect(probeItem(agenda(g, { [unlinked]: reading(44) }))?.detail).toMatch(/45%/);
    expect(probeItem(agenda(g, { [unlinked]: reading(45) }))).toBeUndefined();
    const low = setProbeDryBelow(gardenUnlinked(), unlinked, 10);
    expect(probeItem(agenda(low, { [unlinked]: reading(22) }))).toBeUndefined();
  });
  it('0 turns a planting’s alert off, for an unlinked probe', () => {
    const g = setProbeDryBelow(gardenUnlinked(), unlinked, 0);
    expect(probeDryBelow(g, unlinked)).toBe(0);
    expect(agenda(g, { [unlinked]: reading(0) }).filter((i) => i.category === 'water')).toEqual([]);
  });
  it('0 turns off both the planting alert and the linked-sensor alert', () => {
    const id = 'sensor.soil_sensor_2_moisture';
    const g = gardenWithProbe();
    g.sensors = [{ id: 'sns_2', name: 'Soil Sensor 2', moisture: id, dryBelow: 40 }];
    const off = setProbeDryBelow(g, id, 0);
    expect(agenda(off, { [id]: reading(1) }).filter((i) => i.id.startsWith('dry-'))).toEqual([]);
    // Also from a file that carries the 0 on the linked sensor itself.
    g.sensors[0].dryBelow = 0;
    expect(agenda(g, { [id]: reading(1) }).filter((i) => i.id.startsWith('dry-'))).toEqual([]);
  });
  it('plantingProbeAlerts takes only fresh values and falls back to the id’s own number for the label', () => {
    const g = gardenWithProbe();
    expect(plantingProbeAlerts(g, { 'sensor.soil_sensor_2_moisture': 5 })[0]).toMatchObject({ label: '#2', plantName: 'Tomato', value: 5, dryBelow: 30 });
    expect(plantingProbeAlerts(g, { 'sensor.soil_sensor_2_moisture': null })).toEqual([]);
  });
});
