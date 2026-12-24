// Opening valves, and above all closing them.
import { expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Bed, Garden, IrrigationEvent } from '../../../src/core/model/types.ts';
import type { Steps, World } from '../steps.ts';
import { app, ask, bedNamed, garden, start, stop, withBed } from './world.ts';

const MINUTE = 60000;
const valve = (id: string) => (b: Bed): Bed => ({ ...b, irrigation: { ...b.irrigation, valveEntity: id } });
const water = async (w: World, name: string, minutes: unknown) => ask(w, 'POST', `/api/irrigation/${(await bedNamed(w, name)).id}/run`, { minutes });
const state = async (w: World) => (await app(w).api('GET', '/api/irrigation')).json as { active: { bedId: string; minutes: number }[]; events: IrrigationEvent[] };

export const wateringSteps = (steps: Steps) => steps
  .on('{string} is watered by {string}', async (w, name, entity) => {
    const saved = await app(w).saveGarden((g) => withBed(g, name, valve(entity)));
    expect(saved.status, saved.text).toBe(200);
  })
  .on('{string} is watered by {string} in an old garden file', async (w, name, entity) => {
    await stop(w);
    const file = join(w.dataDir, 'garden.json');
    writeFileSync(file, JSON.stringify(withBed(JSON.parse(readFileSync(file, 'utf8')) as Garden, name, valve(entity))));
    await start(w);
  })
  .on('I save the garden with {string} watered by {string}', async (w, name, entity) => {
    w.before = await garden(w);
    w.answer = await app(w).saveGarden((g) => withBed(g, name, valve(entity)));
  })
  .on('I water {string} for {word} minutes', (w, name, minutes: string) => water(w, name, Number.isNaN(Number(minutes)) ? minutes : Number(minutes)))
  .on('the run is planned for {number} minutes', async (w, minutes) => expect((await state(w)).active.map((r) => r.minutes)).toEqual([minutes]))
  .on('I stop watering {string}', async (w, name) => ask(w, 'POST', `/api/irrigation/${(await bedNamed(w, name)).id}/stop`))
  .on('{string} is on', ({ outside }, entity) => expect(outside.ha.isOn(entity)).toBe(true))
  .on('{string} is off', ({ outside }, entity) => expect(outside.ha.isOn(entity)).toBe(false))
  .on('{string} is shown as being watered', async (w, name) => expect((await state(w)).active.map((r) => r.bedId)).toEqual([(await bedNamed(w, name)).id]))
  .on('the watering is in the log', async (w) => {
    const { active, events } = await state(w);
    expect(active).toEqual([]);
    expect(events).toHaveLength(1);
    expect(events[0].bedId).toBe((await bedNamed(w, 'Bed 1')).id);
  })
  .on('no watering is in the log', async (w) => expect(await state(w)).toMatchObject({ active: [], events: [] }))
  .on('{number} minutes pass', (w, minutes) => w.outside.clock.advance(minutes * MINUTE + 1000))
  .on('{number} seconds pass', (w, seconds) => w.outside.clock.advance(seconds * 1000))
  .on('Home Assistant opens valves but answers with an error', ({ outside }) => void (outside.ha.failAfterOpening = true))
  .on('Jardin is shut down', (w) => stop(w))
  .on('a watering of {string} was cut off by a crash an hour ago', async (w, name) => {
    await water(w, name, 10);
    expect(w.outside.ha.isOn('switch.bed_valve')).toBe(true);
    await stop(w, { crash: true });
    w.outside.clock.set(w.outside.clock.now() + 60 * MINUTE);
  })
  .on('I log {number} minutes of watering by hand on {string}', async (w, minutes, name) => {
    expect((await ask(w, 'POST', `/api/irrigation/${(await bedNamed(w, name)).id}/log`, { minutes })).status).toBe(200);
  });
