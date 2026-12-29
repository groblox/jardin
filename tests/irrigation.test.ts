// The irrigation controller by itself: what may be opened, for how long, and a valve that always closes,
// whatever Home Assistant or this process does.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createIrrigation, type Irrigation } from '../server/irrigation/irrigation.ts';
import { createJsonFiles } from '../server/storage/files.ts';
import { defaultIrrigation, newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import type { BedIrrigation, Garden } from '../src/core/model/types.ts';
import { removeDir, tempDir } from './support/app.ts';
import { fakeClock } from './support/clock.ts';

const MINUTE = 60_000;
const bed = (id: string, valveEntity: string, extra: Partial<BedIrrigation> = {}) => newBed({ id, name: id, irrigation: { ...defaultIrrigation(), valveEntity, ...extra } });
const garden: Garden = {
  ...sampleGarden(),
  beds: [bed('a', 'switch.shared'), bed('b', 'switch.shared'), bed('lock', 'lock.front_door'), bed('long', 'valve.long', { maxMinutes: 9999 }), bed('c', 'switch.c')],
};

let dir: string;
let clock: ReturnType<typeof fakeClock>;
let irr: Irrigation;
let ha: { calls: [string, boolean][]; failOpen: boolean; failClose: boolean };

const onDisk = () => JSON.parse(readFileSync(join(dir, 'irrigation.json'), 'utf8'));
const boot = () =>
  createIrrigation({
    garden: () => garden,
    ha: {
      read: async () => undefined,
      setValve: async (id, open) => {
        await new Promise((r) => setTimeout(r, 2));
        ha.calls.push([id, open]);
        if (open ? ha.failOpen : ha.failClose) throw new Error('HA unavailable');
      },
    },
    weather: { forecast: async () => { throw new Error('offline'); } },
    files: createJsonFiles(dir),
    clock,
  });

beforeEach(async () => {
  dir = tempDir('irrigation');
  clock = fakeClock('2027-06-15T12:00:00Z');
  ha = { calls: [], failOpen: false, failClose: false };
  irr = await boot();
  await irr.open();
});
afterEach(() => removeDir(dir));

describe('what may be opened', () => {
  it('refuses anything that is not a switch, valve or input_boolean, before calling Home Assistant', async () => {
    await expect(irr.start('lock', 5)).rejects.toMatchObject({ status: 400 });
    expect(ha.calls).toEqual([]);
  });

  it('refuses bad minutes before opening the valve', async () => {
    for (const minutes of [NaN, -3, 0, Infinity]) await expect(irr.start('a', minutes)).rejects.toMatchObject({ status: 400 });
    expect(ha.calls).toEqual([]);
    await expect(irr.logByHand('a', Number('abc'))).rejects.toMatchObject({ status: 400 });
  });

  it('will not run one valve for two beds at once', async () => {
    await irr.start('a', 5);
    await expect(irr.start('b', 5)).rejects.toThrow('already open for another bed');
    await irr.stop('a');
    await expect(irr.start('b', 5)).resolves.toMatchObject({ bedId: 'b' });
  });

  it('caps an automatic run at two hours whatever the bed says', async () => {
    expect((await irr.start('long', 5000, 'auto')).minutes).toBe(120);
  });
});

describe('runs that race', () => {
  it('lets only one start through for a bed, and logs a run once however many closes race', async () => {
    const [a, b] = await Promise.allSettled([irr.start('a', 5), irr.start('a', 5)]);
    expect([a.status, b.status]).toEqual(['fulfilled', 'rejected']);
    expect(ha.calls.filter(([, open]) => open)).toHaveLength(1);
    await Promise.all([irr.stop('a'), irr.stop('a')]);
    expect(irr.state().events).toHaveLength(1);
    expect(irr.state().active).toEqual([]);
  });

  it('runs two beds on two valves side by side', async () => {
    await Promise.all([irr.start('a', 5), irr.start('c', 10)]);
    await clock.advance(6 * MINUTE);
    expect(irr.state().active.map((r) => r.bedId)).toEqual(['c']);
    await clock.advance(5 * MINUTE);
    expect(irr.state().active).toEqual([]);
  });
});

describe('a valve that will not answer', () => {
  it('keeps closing after a failed start until Home Assistant answers, without logging a run', async () => {
    ha.failOpen = ha.failClose = true;
    await expect(irr.start('a', 5)).rejects.toThrow('HA unavailable');
    expect(irr.state().active).toEqual([]);
    expect(onDisk().mustClose).toEqual(['switch.shared']);

    ha.calls.length = 0;
    await clock.advance(15_000);
    expect(ha.calls).toEqual([['switch.shared', false]]);

    ha.failClose = false;
    await clock.advance(15_000);
    expect(onDisk().mustClose).toEqual([]);

    ha.calls.length = 0;
    await clock.advance(60_000);
    expect(ha.calls).toEqual([]);
    expect(irr.state().events).toEqual([]);
  });

  it('has nothing to retry when the close worked', async () => {
    ha.failOpen = true;
    await expect(irr.start('a', 5)).rejects.toThrow();
    ha.calls.length = 0;
    await clock.advance(15_000);
    expect(ha.calls).toEqual([]);
  });

  it('reports a stop that could not close the valve, and keeps retrying from then on', async () => {
    await irr.start('a', 30);
    ha.failClose = true;
    await expect(irr.stop('a')).rejects.toMatchObject({ status: 502 });
    expect(Date.parse(irr.state().active[0].endsAt)).toBeLessThanOrEqual(clock.now());
    ha.failClose = false;
    await clock.advance(15_000);
    expect(irr.state().active).toEqual([]);
  });

  it('puts the valve on disk before it opens, so a crash in between is cleaned up at the next start', async () => {
    let seen: string[] = [];
    const push = ha.calls.push.bind(ha.calls);
    ha.calls.push = (c) => {
      if (c[1]) seen = onDisk().mustClose;
      return push(c);
    };
    await irr.start('c', 5);
    expect(seen).toEqual(['switch.c']);
    expect(onDisk().mustClose).toEqual([]);
    expect(onDisk().active).toHaveLength(1);
  });

  it('closes an overdue run left by an earlier process', async () => {
    await irr.start('a', 5);
    clock.set(clock.now() + 60 * MINUTE);
    ha.calls.length = 0;
    const next = await boot();
    await next.open();
    expect(ha.calls).toEqual([['switch.shared', false]]);
    expect(next.state().events[0]).toMatchObject({ bedId: 'a', minutes: 5 });
  });

  it('closes everything when Jardin is stopped, and logs what really ran', async () => {
    await irr.start('a', 30);
    await clock.advance(10 * MINUTE);
    await irr.close();
    expect(ha.calls.at(-1)).toEqual(['switch.shared', false]);
    expect(irr.state().events[0]).toMatchObject({ minutes: 10, note: 'Jardin was stopped' });
    expect(existsSync(join(dir, 'irrigation.json'))).toBe(true);
  });
});
