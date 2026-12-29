// Connecting to Home Assistant, and what Jardin may see and do there.
import { expect } from 'vitest';
import { sample } from '../../support/gardens.ts';
import { HA_TOKEN, HA_URL } from '../../support/outside.ts';
import type { Steps, World } from '../steps.ts';
import { ask, fitToRead, start } from './world.ts';

const connect = (w: World, url: string, token: string) => ask(w, 'PUT', '/api/ha/config', { url, token });
const devices = async (w: World): Promise<string[]> => (await ask(w, 'GET', '/api/ha/entities')).json.map((e: { id: string }) => e.id);

export const homeAssistantSteps = (steps: Steps) => steps
  .on('Jardin is running with my Home Assistant connected', (w) => start(w, { connected: true, garden: sample() }))
  .on('I ask for the state of the connection', (w) => ask(w, 'GET', '/api/ha/status'))
  .on('the mode is {string}', ({ answer }, mode) => expect(answer.json).toMatchObject({ mode, ok: true }))
  .on('there are sample probes and valves to play with', async (w) => {
    const list = await devices(w);
    for (const kind of ['sensor.', 'switch.']) expect(list.some((id) => id.startsWith(kind)), kind).toBe(true);
  })
  .on('I connect it to my Home Assistant with the right token', (w) => connect(w, HA_URL, HA_TOKEN))
  .on('I connect it to my Home Assistant with a wrong token', (w) => connect(w, HA_URL, 'a-wrong-token'))
  .on('I connect it to Home Assistant at {string}', (w, address) => connect(w, address, HA_TOKEN))
  .on('I connect it to an address where a plain web page answers', (w) => connect(w, 'http://web-page.example', HA_TOKEN))
  .on('the connection is good', ({ answer }) => expect(answer.json).toMatchObject({ mode: 'manual', ok: true, version: expect.any(String) }))
  .on('the connection is not good and the reason is given', ({ answer }) => {
    expect(answer.json).toMatchObject({ mode: 'manual', ok: false });
    fitToRead(answer.json.error);
  })
  .on('the token is nowhere in the answer', ({ answer }) => expect(answer.text).not.toContain('a-wrong-token'))
  .on('the list of devices holds {string} and {string}', async (w, a, b) => expect(await devices(w)).toEqual(expect.arrayContaining([a, b])))
  .on('the list of devices holds no lock, camera or person', async (w) => {
    const list = await devices(w);
    expect(list).toContain('switch.bed_valve');
    expect(list.filter((id) => /^(lock|camera|person)\./.test(id))).toEqual([]);
  })
  .on('Home Assistant goes offline', ({ outside }) => void (outside.ha.offline = true))
  .on('Home Assistant comes back', ({ outside }) => void (outside.ha.offline = false))
  .on('asking for the list of devices answers {number} with a message fit to read', async (w, status) => {
    const answer = await ask(w, 'GET', '/api/ha/entities');
    expect(answer.status).toBe(status);
    fitToRead(answer.json.error);
  })
  .on('the garden, the plan and the journal still work', async (w) => {
    const { json } = await ask(w, 'GET', '/api/garden');
    const saved = await ask(w, 'PUT', '/api/garden', { ...json, journal: [...json.journal, { id: 'note', date: '2027-06-15', kind: 'note', text: 'Still here' }] }, { 'X-Jardin-Base': json.updatedAt });
    expect(saved.status).toBe(200);
    expect((await ask(w, 'GET', '/api/agenda')).status).toBe(200);
  })
  .on('I ask the server to run {string}', async (w, action: string) => {
    for (const path of ['/api/ha/service', '/api/ha/services/lock/unlock', '/api/services/lock/unlock']) await ask(w, 'POST', path, { service: action, entity_id: 'lock.front_door' });
  })
  .on('Home Assistant was not asked to do anything', ({ outside }) => expect(outside.ha.calls).toEqual([]))
  .on('Home Assistant was asked for {string}', ({ answer, outside }, service) => {
    expect(answer.status).toBe(200);
    expect(outside.ha.calls.map((c: { service: string }) => c.service)).toEqual([service]);
  });
