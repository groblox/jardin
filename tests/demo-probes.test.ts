// Demo mode (no Home Assistant): eight numbered soil probes, so assigning one to a planting works out of the box.
import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'jardin-demo-'));
for (const k of ['HA_URL', 'HA_TOKEN', 'SUPERVISOR_TOKEN']) delete process.env[k];

const { getStates, entityLite, haMode, readSensor } = await import('../server/ha.ts');
const { discoverSoilProbes, probeProblem } = await import('../src/core/soilprobes.ts');
const { sensorProblem } = await import('../src/core/sensors.ts');

describe('demo soil probes', () => {
  it('has #1–#8, with #7 gone quiet and #8 offline', async () => {
    expect(haMode()).toBe('demo');
    const probes = discoverSoilProbes((await getStates()).map(entityLite));
    expect(probes.map((p) => p.label)).toEqual(['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8']);
    expect(probes.map((p) => p.name)).toEqual(Array.from({ length: 8 }, (_, i) => `Soil Sensor #${i + 1}`));
    const now = Date.now();
    expect(probes.slice(0, 6).every((p) => probeProblem(p, now) === null && p.reading.value != null)).toBe(true);
    expect(probeProblem(probes[6], now)?.kind).toBe('stale');
    expect(probeProblem(probes[7], now)?.kind).toBe('unavailable');
  });
  it('keeps the demo beds’ own sensors readable', async () => {
    const r = await readSensor('sensor.demo_bed_2_soil_moisture');
    expect(sensorProblem(r, Date.now())).toBeNull();
  });
});
