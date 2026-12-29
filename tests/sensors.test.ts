import { describe, expect, it } from 'vitest';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { drySensors, groupSensorEntities, probeDryBelow, sensorEntityIds, setDryBelow, setProbeDryBelow, type EntityLite } from '../src/core/water/sensors.ts';

const e = (id: string, name: string, state: string, unit: string, deviceClass?: string): EntityLite => ({ id, name, state, unit, deviceClass });

const ENTITIES: EntityLite[] = [
  e('sensor.soil_meter_1_soil_moisture', 'Soil meter 1 Soil moisture', '23.3', '%', 'moisture'),
  e('sensor.soil_meter_1_temperature', 'Soil meter 1 Temperature', '73.2', '°F', 'temperature'),
  e('sensor.soil_meter_1_battery', 'Soil meter 1 Battery', '100', '%', 'battery'),
  e('sensor.greenhouse_2_temperature', 'Greenhouse 2 Temperature', '72.9', '°F', 'temperature'),
  e('sensor.greenhouse_2_humidity', 'Greenhouse 2 Humidity', '53', '%', 'humidity'),
  e('sensor.lumi_thpressure_temperature', 'LUMI THpressure Temperature', '73.1', '°F', 'temperature'),
  e('sensor.lumi_thpressure_temperature_2', 'LUMI THpressure Temperature', '73.2', '°F', 'temperature'),
  e('sensor.lumi_thpressure_humidity_2', 'LUMI THpressure Humidity', '50', '%', 'humidity'),
  e('sensor.qingping_relative_humidity', 'Qingping Humidity', '54.5', '%', 'humidity'),
  // Forecasts and statistics helpers are not devices.
  e('sensor.pirateweather_dew_point_0d', 'PirateWeather Dew Point 0d', '53', '°F', 'temperature'),
  e('sensor.porch_greenhouse_humidity_24h_average', 'Porch humidity 24h average', '84', '%', 'humidity'),
];

describe('linked sensors', () => {
  it('groups temperature, humidity and soil moisture by device', () => {
    const g = groupSensorEntities(ENTITIES);
    const by = Object.fromEntries(g.map((s) => [s.name, s]));
    expect(Object.keys(by).sort()).toEqual(['Greenhouse 2', 'LUMI THpressure', 'LUMI THpressure (2)', 'Qingping', 'Soil meter 1']);
    expect(by['Soil meter 1']).toMatchObject({ moisture: 'sensor.soil_meter_1_soil_moisture', temperature: 'sensor.soil_meter_1_temperature' });
    expect(by['Soil meter 1'].humidity).toBeUndefined();
    expect(by['LUMI THpressure (2)']).toMatchObject({ temperature: 'sensor.lumi_thpressure_temperature_2', humidity: 'sensor.lumi_thpressure_humidity_2' });
    expect(by['Qingping'].humidity).toBe('sensor.qingping_relative_humidity');
  });

  it('flags soil below its dry level only', () => {
    const [soil] = groupSensorEntities(ENTITIES);
    const sensors = [{ ...soil, dryBelow: 25 }, { id: 'x', name: 'No alert', moisture: 'sensor.other' }];
    expect(drySensors({ sensors }, { 'sensor.soil_meter_1_soil_moisture': 23.3, 'sensor.other': 1 })).toEqual([{ sensorId: soil.id, name: 'Soil meter 1', value: 23.3, dryBelow: 25 }]);
    expect(drySensors({ sensors }, { 'sensor.soil_meter_1_soil_moisture': 30 })).toEqual([]);
    expect(drySensors({ sensors }, { 'sensor.soil_meter_1_soil_moisture': null })).toEqual([]);
    expect(sensorEntityIds(sensors)).toEqual(['sensor.soil_meter_1_soil_moisture', 'sensor.soil_meter_1_temperature', 'sensor.other']);
  });
});

describe('“dry below” levels', () => {
  const id = 'sensor.soil_sensor_2';
  const linked = [{ id: 'sns_2', name: 'Sensor 2', moisture: id, dryBelow: 40 }];
  const garden = () => ({ ...sampleGarden(), sensors: linked.map((s) => ({ ...s })) });

  it('cannot link a probe whose id is not <device>_<kind>', () => {
    expect(groupSensorEntities([e(id, 'Soil Sensor 2', '22', '%', 'moisture')])).toEqual([]);
  });

  it('keeps an existing linked level, and lets the probe’s own level win', () => {
    expect(setDryBelow(garden(), id)).toBe(40);
    const g = { ...garden(), probeDryBelow: { [id]: 20 } };
    expect(probeDryBelow(g, id)).toBe(20);
    expect(drySensors(g, { [id]: 30 })).toEqual([]);
    expect(drySensors(g, { [id]: 19 })).toMatchObject([{ sensorId: 'sns_2', dryBelow: 20 }]);
  });

  it('defaults to 30% for planting use, but a linked sensor with no level raises nothing', () => {
    const g = { ...sampleGarden(), sensors: [{ id: 'sns_2', name: 'Sensor 2', moisture: id }] };
    expect(setDryBelow(g, id)).toBeUndefined();
    expect(probeDryBelow(g, id)).toBe(30);
    expect(drySensors(g, { [id]: 1 })).toEqual([]);
  });

  it('0 turns the linked alert off and is stored as 0', () => {
    const g = setProbeDryBelow(garden(), id, 0);
    expect(g.probeDryBelow).toEqual({ [id]: 0 });
    expect(probeDryBelow(g, id)).toBe(0);
    expect(drySensors(g, { [id]: 0 })).toEqual([]);
    expect(drySensors(g, { [id]: -1 })).toEqual([]);
    expect(drySensors({ sensors: [{ ...linked[0], dryBelow: 0 }] }, { [id]: 0 })).toEqual([]);
  });

  it('leaves one level behind: setting or clearing replaces the linked sensor’s older one', () => {
    const before = garden();
    const set = setProbeDryBelow(before, id, 55.4);
    expect(set.probeDryBelow).toEqual({ [id]: 55 });
    expect('dryBelow' in set.sensors![0]).toBe(false);
    expect(before.sensors![0].dryBelow).toBe(40);
    const cleared = setProbeDryBelow(set, id, undefined);
    expect('probeDryBelow' in cleared).toBe(false);
    expect(probeDryBelow(cleared, id)).toBe(30);
    expect(setProbeDryBelow(before, id, undefined).sensors![0]).not.toHaveProperty('dryBelow');
    expect(setProbeDryBelow(set, id, 55)).toBe(set);
    expect(setProbeDryBelow(cleared, id, undefined)).toBe(cleared);
  });
});
