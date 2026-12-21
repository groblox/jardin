// Irrigation safeguards: what may be opened, for how long, and a valve that may be open after a failed start.
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Garden } from '../src/core/types.ts';

const dir = mkdtempSync(join(tmpdir(), 'jardin-valves-'));
process.env.DATA_DIR = dir;

// A fake Home Assistant that can be made to fail opening, closing or both.
const ha = vi.hoisted(() => ({ calls: [] as [string, boolean][], failOpen: false, failClose: false }));
vi.mock('../server/ha.ts', () => ({
  setSwitch: async (id: string, on: boolean) => {
    ha.calls.push([id, on]);
    if (on ? ha.failOpen : ha.failClose) throw new Error('HA unavailable');
  },
  readSensor: async () => undefined,
}));
vi.mock('../server/weather.ts', () => ({ getForecast: async () => { throw new Error('offline'); } }));

const irr = await import('../server/irrigation.ts');
const { newBed, sampleGarden, defaultIrrigation } = await import('../src/core/defaults.ts');

const bed = (id: string, valveEntity: string, extra: Partial<ReturnType<typeof defaultIrrigation>> = {}) =>
  newBed({ id, name: id, irrigation: { ...defaultIrrigation(), valveEntity, ...extra } });
const garden: Garden = {
  ...sampleGarden(),
  beds: [bed('a', 'switch.shared'), bed('b', 'switch.shared'), bed('lock', 'lock.front_door'), bed('long', 'valve.long', { maxMinutes: 9999 })],
};

beforeAll(async () => {
  vi.useFakeTimers();
  await irr.initIrrigation(() => garden);
});
beforeEach(() => {
  ha.calls.length = 0;
  ha.failOpen = ha.failClose = false;
});
afterAll(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

describe('what may be opened', () => {
  it('refuses anything that is not a switch, valve or input_boolean, before calling Home Assistant', async () => {
    await expect(irr.startRun('lock', 5)).rejects.toMatchObject({ status: 400 });
    expect(ha.calls).toEqual([]);
  });

  it('will not run one valve for two beds at once', async () => {
    await irr.startRun('a', 5);
    await expect(irr.startRun('b', 5)).rejects.toThrow('already open for another bed');
    await irr.stopRun('a');
    await expect(irr.startRun('b', 5)).resolves.toMatchObject({ bedId: 'b' });
    await irr.stopRun('b');
  });

  it('caps an automatic run at two hours whatever the bed says', async () => {
    const run = await irr.startRun('long', 5000, 'auto');
    expect(run.minutes).toBe(irr.irrigationState().active[0].minutes);
    expect(run.minutes).toBe(120);
    await irr.stopRun('long');
  });
});

describe('a start that fails with the valve possibly open', () => {
  const saved = () => JSON.parse(readFileSync(join(dir, 'irrigation.json'), 'utf8')).mustClose;

  it('keeps closing it until Home Assistant answers, without logging a run', async () => {
    const events = irr.irrigationState().events.length;
    ha.failOpen = ha.failClose = true;
    await expect(irr.startRun('a', 5)).rejects.toThrow('HA unavailable');
    expect(irr.irrigationState().active).toEqual([]);
    expect(saved()).toEqual(['switch.shared']);

    ha.calls.length = 0;
    await vi.advanceTimersByTimeAsync(15000);
    expect(ha.calls).toEqual([['switch.shared', false]]);

    ha.failClose = false;
    ha.calls.length = 0;
    await vi.advanceTimersByTimeAsync(15000);
    expect(ha.calls).toEqual([['switch.shared', false]]);
    await vi.waitFor(() => expect(saved()).toEqual([]));

    ha.calls.length = 0;
    await vi.advanceTimersByTimeAsync(15000);
    expect(ha.calls).toEqual([]);
    expect(irr.irrigationState().events.length).toBe(events);
  });

  it('has nothing to retry when the close worked', async () => {
    ha.failOpen = true;
    await expect(irr.startRun('a', 5)).rejects.toThrow();
    ha.calls.length = 0;
    await vi.advanceTimersByTimeAsync(15000);
    expect(ha.calls).toEqual([]);
  });
});
