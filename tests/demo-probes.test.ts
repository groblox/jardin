// Demo mode (no Home Assistant): eight numbered soil probes, so assigning one to a planting works out of the box.
import { describe, it, expect } from 'vitest';
import { createDemo } from '../server/integrations/home-assistant/demo.ts';
import { entityLite } from '../server/integrations/home-assistant/entity.ts';
import { entityReading, sensorProblem } from '../src/core/water/sensors.ts';
import { discoverSoilProbes } from '../src/core/water/soilprobes.ts';

const demo = createDemo(Date.now);

describe('demo soil probes', () => {
  it('has #1–#8, with #7 gone quiet and #8 offline', () => {
    const probes = discoverSoilProbes(demo.states().map(entityLite));
    expect(probes.map((p) => p.label)).toEqual(['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8']);
    expect(probes.map((p) => p.name)).toEqual(Array.from({ length: 8 }, (_, i) => `Soil Sensor #${i + 1}`));
    const now = Date.now();
    expect(probes.slice(0, 6).every((p) => sensorProblem(p.reading, now) === null && p.reading.value != null)).toBe(true);
    expect(sensorProblem(probes[6].reading, now)?.kind).toBe('stale');
    expect(sensorProblem(probes[7].reading, now)?.kind).toBe('unavailable');
  });
  it('keeps the demo beds’ own sensors readable', () => {
    const r = entityReading(demo.state('sensor.demo_bed_2_soil_moisture')!);
    expect(sensorProblem(r, Date.now())).toBeNull();
  });
});
