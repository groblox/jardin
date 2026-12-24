// Saving: restarts, two devices at once, backups, damaged files, and one server per garden.
import { expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Garden } from '../../../src/core/model/types.ts';
import { acquireLock, releaseLock } from '../../../server/storage/lock.ts';
import { bed, sample } from '../../support/gardens.ts';
import type { Steps, World } from '../steps.ts';
import { app, ask, garden, start, stop } from './world.ts';

const file = (w: World) => join(w.dataDir, 'garden.json');
/** The garden as it was when opened, with a new name. */
const named = (w: World, name: string): Garden => ({ ...w.opened, site: { ...w.opened.site, name } });
const save = (w: World, g: Garden, headers: Record<string, string> = { 'X-Jardin-Base': w.opened.updatedAt }) => ask(w, 'PUT', '/api/garden', g, headers);

export const dataSteps = (steps: Steps) => steps
  .on('I save the garden with a bed called {string}', async (w, name) => {
    expect((await app(w).saveGarden((g) => ({ ...g, beds: [...g.beds, bed(4, 4, [], { name })] }))).status).toBe(200);
  })
  .on('Jardin starts again', async (w) => {
    await stop(w);
    await start(w);
  })
  .on('the garden has a bed called {string}', async (w, name) => expect((await garden(w)).beds.map((b) => b.name)).toContain(name))

  .on('the garden is open on my phone and on my computer', async (w) => void (w.opened = await garden(w)))
  .on('I save on the phone and then on the computer', async (w) => {
    expect((await save(w, named(w, 'From the phone'))).status).toBe(200);
    await save(w, named(w, 'From the computer'));
  })
  .on('the computer is told that the garden changed elsewhere', ({ answer }) => {
    expect(answer.status).toBe(409);
    expect(answer.json.error).toMatch(/changed|another/i);
  })
  .on("the phone's version is still the saved one", async (w) => expect((await garden(w)).site.name).toBe('From the phone'))
  .on("I save on the phone and then choose to keep the computer's version", async (w) => {
    await save(w, named(w, 'From the phone'));
    await save(w, named(w, 'From the computer'), { 'X-Jardin-Overwrite': '1' });
  })
  .on("the computer's version is saved", async (w) => expect((await garden(w)).site.name).toBe('From the computer'))
  .on("the phone's version is in the backups", async (w) => {
    const kept = (await ask(w, 'GET', '/api/backups')).json.find((b: { reason: string }) => b.reason === 'overwrite');
    expect((await ask(w, 'GET', `/api/backups/${kept.name}`)).json.site.name).toBe('From the phone');
  })
  .on('I save the garden with every bed removed', async (w) => {
    w.before = await garden(w);
    expect(w.before.beds.length).toBeGreaterThan(0);
    await app(w).saveGarden((g) => ({ ...g, beds: [] }));
    expect((await garden(w)).beds).toEqual([]);
  })
  .on('a backup from before holds all the beds', async (w) => {
    const [newest] = (await ask(w, 'GET', '/api/backups')).json;
    expect((await ask(w, 'GET', `/api/backups/${newest.name}`)).json.beds).toEqual(w.before.beds);
  })

  .on('{number} saves arrive one right after another', async (w, count) => {
    const g = await garden(w);
    const saves = await Promise.all(Array.from({ length: count }, (_, i) => app(w).api('PUT', '/api/garden', { ...g, site: { ...g.site, name: `Save ${i}` } }, { 'X-Jardin-Overwrite': '1' })));
    expect(saves.map((s) => s.status)).toEqual(saves.map(() => 200));
    w.lastSave = saves.map((s) => s.json.updatedAt).sort().at(-1);
  })
  .on('the backups hold every version that was replaced', async (w) => {
    const list: { name: string }[] = (await ask(w, 'GET', '/api/backups')).json;
    const kept = await Promise.all(list.map(async (b) => (await ask(w, 'GET', `/api/backups/${b.name}`)).json.site.name));
    const last = (await garden(w)).site.name;
    expect(kept).toEqual(expect.arrayContaining(['Save 0', 'Save 1', 'Save 2', 'Save 3'].filter((name) => name !== last)));
  })
  .on('the garden file is complete and holds the last save', async (w) => {
    const onDisk = JSON.parse(readFileSync(file(w), 'utf8'));
    expect(onDisk).toEqual(await garden(w));
    expect(onDisk.updatedAt).toBe(w.lastSave);
    expect(onDisk.beds).toHaveLength(sample().beds.length);
  })
  .on('no half-written files are left behind', ({ dataDir }) => expect(readdirSync(dataDir).filter((f) => !/\.json$|^backups$|^photos$/.test(f))).toEqual([]))

  .on('the saved garden file is cut off in the middle', async (w) => {
    await start(w, { garden: sample() });
    await stop(w);
    w.cutOff = readFileSync(file(w), 'utf8').slice(0, 2000);
    writeFileSync(file(w), w.cutOff);
  })
  .on('Jardin starts', async (w) => void (w.error = await start(w).then(() => null, (e: Error) => e)))
  .on('it refuses to start and names the file', ({ error }) => expect(error?.message).toContain('garden.json'))
  .on('the file is untouched', (w) => expect(readFileSync(file(w), 'utf8')).toBe(w.cutOff))

  .on('a second Jardin is started on the same data', async (w) => {
    // This process holds the folder, as the first server does.
    w.port = Number(new URL(app(w).base).port);
    await acquireLock(w.dataDir, w.port);
    w.cleanup.push(releaseLock);
    w.second = spawnSync(process.execPath, ['server/index.ts'], { env: { ...process.env, DATA_DIR: w.dataDir, PORT: String(w.port + 1) }, encoding: 'utf8', timeout: 15000 });
  })
  .on('the second one refuses to start and names the first', ({ second, port }) => {
    expect(second.status).toBe(1);
    expect(second.stderr).toContain(`port ${port}`);
  });
