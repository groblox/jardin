import { describe, expect, it } from 'vitest';
import { drySensors, groupSensorEntities, sensorEntityIds, type EntityLite } from '../src/core/sensors.ts';

const e = (id: string, name: string, state: string, unit: string, deviceClass?: string): EntityLite => ({ id, name, state, unit, deviceClass });

const ENTITIES: EntityLite[] = [
  e('sensor.soil_meter_1_soil_moisture', 'Soil meter 1 Soil moisture', '23.3', '%', 'moisture'),
  e('sensor.soil_meter_1_temperature', 'Soil meter 1 Temperature', '73.2', '°F', 'temperature'),
  e('sensor.soil_meter_1_battery', 'Soil meter 1 Battery', '100', '%', 'battery'),
  e('sensor.grnhs_2_temperature', 'GrnHs 2 Temperature', '72.9', '°F', 'temperature'),
  e('sensor.grnhs_2_humidity', 'GrnHs 2 Humidity', '53', '%', 'humidity'),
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
    expect(Object.keys(by).sort()).toEqual(['GrnHs 2', 'LUMI THpressure', 'LUMI THpressure (2)', 'Qingping', 'Soil meter 1']);
    expect(by['Soil meter 1']).toMatchObject({ moisture: 'sensor.soil_meter_1_soil_moisture', temperature: 'sensor.soil_meter_1_temperature' });
    expect(by['Soil meter 1'].humidity).toBeUndefined();
    expect(by['LUMI THpressure (2)']).toMatchObject({ temperature: 'sensor.lumi_thpressure_temperature_2', humidity: 'sensor.lumi_thpressure_humidity_2' });
    expect(by['Qingping'].humidity).toBe('sensor.qingping_relative_humidity');
  });

  it('flags soil below its dry level only', () => {
    const [soil] = groupSensorEntities(ENTITIES);
    const sensors = [{ ...soil, dryBelow: 25 }, { id: 'x', name: 'No alert', moisture: 'sensor.other' }];
    expect(drySensors(sensors, { 'sensor.soil_meter_1_soil_moisture': 23.3, 'sensor.other': 1 })).toEqual([{ sensorId: soil.id, name: 'Soil meter 1', value: 23.3, dryBelow: 25 }]);
    expect(drySensors(sensors, { 'sensor.soil_meter_1_soil_moisture': 30 })).toEqual([]);
    expect(drySensors(sensors, { 'sensor.soil_meter_1_soil_moisture': null })).toEqual([]);
    expect(sensorEntityIds(sensors)).toEqual(['sensor.soil_meter_1_soil_moisture', 'sensor.soil_meter_1_temperature', 'sensor.other']);
  });
});
