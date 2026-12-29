// The server itself: health, access, junk, and the services it asks for weather, maps, messages and advice.
import { expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { baselineAdvice, buildAdviceRequest } from '../../../src/core/planning/advice.ts';
import { readConfig } from '../../../server/config.ts';
import { bed, sample, today, YEAR } from '../../support/gardens.ts';
import { HA_TOKEN } from '../../support/outside.ts';
import type { Steps, World } from '../steps.ts';
import { app, ask, askRaw, bedNamed, fitToRead, garden, start } from './world.ts';

const ACCESS = 'open-sesame-for-the-specs';
const KEYS = { token: 'pushover-app-token-123', user: 'pushover-user-key-456' };

/** Every address the server answers a GET on, read from the code so that a new one is never forgotten. */
const addresses = (): string[] => readdirSync('server/routes').flatMap((f) => [...readFileSync(join('server/routes', f), 'utf8').matchAll(/\.on\('GET', '([^']+)'/g)].map((m) => m[1]));
/** The same addresses with real things filled in. */
async function realAddresses(w: World): Promise<string[]> {
  const { id } = await bedNamed(w, 'Bed 1');
  const [backup] = (await app(w).api('GET', '/api/backups')).json;
  const list = addresses().map((a) => `${a.replace(':bed', id).replace(':name', backup?.name ?? 'garden-none.json').replace(':id', 'none')}?lat=39.95&lon=-75.16&radius=60&hours=24&entity=sensor.bed_moisture&start=2026-01-01&end=2026-01-10&q=here`);
  expect(list.length).toBeGreaterThan(20);
  return list;
}

export const serverSteps = (steps: Steps) => steps
  .on('Jardin is running', (w) => start(w, { garden: sample() }))
  .on('Jardin is running with its default settings', (w) => void (w.config = readConfig({}, process.cwd())))
  .on('it listens on this computer only', ({ config }) => {
    expect(config.host).toBe('127.0.0.1');
    expect(readFileSync('server/index.ts', 'utf8')).toContain('.listen(port, host,');
  })
  .on('Jardin is running with an access token', (w) => start(w, { config: { token: ACCESS } }))
  .on('the health check answers without it', async (w) => expect((await ask(w, 'GET', '/api/health')).json).toMatchObject({ ok: true, authRequired: true }))
  .on('every other address answers 401 without it', async (w) => {
    for (const path of addresses()) expect((await ask(w, 'GET', path)).status, path).toBe(401);
    expect((await ask(w, 'PUT', '/api/garden', {})).status).toBe(401);
  })
  .on('the garden can be read with it', async (w) => expect((await ask(w, 'GET', '/api/garden', undefined, { Authorization: `Bearer ${ACCESS}` })).json.beds).toBeInstanceOf(Array))
  .on('I try {number} wrong tokens', async (w, times) => {
    for (let i = 0; i < times; i++) await ask(w, 'POST', '/api/login', { token: `guess ${i}` });
  })
  .on('the last answer is {number}', ({ answer }, status) => expect(answer.status).toBe(status))
  .on('the answer is {number}', ({ answer }, status) => expect(answer.status).toBe(status))
  .on('the answer is {number} with a message fit to read', ({ answer }, status) => {
    expect(answer.status, answer.text.slice(0, 300)).toBe(status);
    fitToRead(answer.json?.error);
  })

  .on('I read everything the server will tell me', async (w) => {
    w.told = [];
    for (const path of await realAddresses(w)) {
      const { text, headers } = await ask(w, 'GET', path);
      w.told.push(`${path} ${text} ${JSON.stringify([...headers])}`);
    }
  })
  .on('neither the Home Assistant token nor its header appears anywhere', ({ told }) => {
    expect(told.join('\n')).toContain('sensor.bed_moisture');
    for (const answer of told) expect(answer).not.toMatch(new RegExp(`${HA_TOKEN}|Bearer`, 'i'));
  })
  .on('I ask for the file {string}', async (w, path) => {
    await ask(w, 'PUT', '/api/ha/config', { url: 'http://ha.example', token: HA_TOKEN });
    w.raw = await askRaw(app(w).base, path);
  })
  .on('no secret or data file is returned', ({ raw }) => {
    // Either a refusal, or the page itself, which any unknown address gets.
    if (raw.status === 200) expect(raw.type).toContain('text/html');
    expect(raw.text).not.toMatch(new RegExp(`${HA_TOKEN}|"token"|"dependencies"`));
  })
  .on('the health check answers {string} with the version, the start time and the features', async (w, key) => {
    const { status, json } = await ask(w, 'GET', '/api/health');
    expect(status).toBe(200);
    expect(json).toMatchObject({ [key]: true, version: JSON.parse(readFileSync('package.json', 'utf8')).version, features: expect.arrayContaining([expect.any(String)]) });
    expect(Date.parse(json.startedAt)).toBe(w.outside.clock.now());
  })
  .on('I ask the server for {string}', (w, path) => ask(w, 'GET', path))
  .on('I ask for the garden at {string}', (w, path) => ask(w, 'GET', path))
  .on('I get the garden', async (w) => expect(w.answer.json).toEqual(await garden(w)))
  .on('I send "{text}" as the garden', async (w, body) => {
    w.before = await garden(w);
    await ask(w, 'PUT', '/api/garden', body);
  })
  .on('I send {number} million bytes as the garden', (w, millions) => ask(w, 'PUT', '/api/garden', `{"name":"${'x'.repeat(millions * 1e6)}"}`))
  .on('the saved garden is unchanged', async (w) => {
    expect(await garden(w)).toEqual(w.before);
    expect(JSON.parse(readFileSync(join(w.dataDir, 'garden.json'), 'utf8'))).toEqual(w.before);
  })

  // Weather
  .on('Jardin is running without any saved weather', (w) => {
    w.firstDay = true;
    return start(w);
  })
  .on('the weather service cannot be reached', async (w) => {
    if (!w.firstDay) {
      w.kept = (await ask(w, 'GET', '/api/weather?lat=39.95&lon=-75.16')).json;
      // Long enough that the server would like a newer one.
      w.outside.clock.set(w.outside.clock.now() + 3 * 3600000);
    }
    w.outside.weather.offline = true;
  })
  .on('I ask for the forecast', (w) => ask(w, 'GET', '/api/weather?lat=39.95&lon=-75.16'))
  .on('I ask for the forecast at latitude {word} and longitude {word}', (w, lat, lon) => ask(w, 'GET', `/api/weather?lat=${lat}&lon=${lon}`))
  .on('I get {number} days of weather around today', ({ answer: { status, json } }, days) => {
    expect(status).toBe(200);
    expect(json.daily).toHaveLength(days);
    expect(json.daily.map((d: { date: string }) => d.date)).toContain(json.today);
  })
  .on('I get the last forecast Jardin kept', ({ answer, kept }) => {
    expect(answer.status).toBe(200);
    expect(answer.json).toEqual(kept);
  })

  // Maps: no test can reach a map service, so they are down without further help.
  .on('the map services cannot be reached', () => {})
  .on('I search for an address', (w) => ask(w, 'GET', '/api/geocode?q=1+Garden+Lane'))
  .on('I search for an empty address', (w) => ask(w, 'GET', '/api/geocode?q='))
  .on('I get an empty list', ({ answer }) => expect([answer.status, answer.json]).toEqual([200, []]))

  // Messages
  .on('I send a test message', (w) => ask(w, 'POST', '/api/notify/test'))
  .on('Home Assistant shows a message about the garden', ({ answer, outside }) => {
    expect(answer.status).toBe(200);
    expect(outside.ha.calls).toEqual([{ service: 'persistent_notification.create', data: expect.objectContaining({ title: expect.stringContaining('Garden'), message: expect.any(String) }) }]);
  })
  .on('I save my Pushover keys', (w) => ask(w, 'PUT', '/api/pushover', KEYS))
  .on('Jardin says that Pushover is set up', async (w) => expect((await ask(w, 'GET', '/api/pushover')).json).toMatchObject({ configured: true }))
  .on('the keys are in no answer from the server', async (w) => {
    for (const path of await realAddresses(w)) expect((await ask(w, 'GET', path)).text, path).not.toMatch(new RegExp(Object.values(KEYS).join('|')));
  })
  .on('I choose Pushover without keys and send a test message', async (w) => {
    await app(w).saveGarden((g) => ({ ...g, notify: { ...g.notify, via: 'pushover' } }));
    await ask(w, 'POST', '/api/notify/test');
  })
  .on('the answer is an error that says what to set up', ({ answer }) => {
    expect(answer.status).toBe(400);
    expect(answer.json.error).toMatch(/Pushover.*token.*key.*Settings/);
  })

  // Claude
  .on('Jardin is running on a computer without Claude', (w) => start(w, { config: { claude: { bin: 'no-such-program-here', model: 'sonnet', timeoutMs: 5000, useApiKey: false } } }))
  .on('I ask Claude for a plan', async (w) => {
    w.request = buildAdviceRequest([{ bed: bed(4, 8) }], [{ plantId: 'tomato' }], { site: sample().site, season: YEAR + 1, notBefore: today() }, 2, today());
    await ask(w, 'POST', '/api/plan/advise', { request: w.request });
  })
  .on('the built-in estimate still works', ({ request }) => expect(baselineAdvice(request).quantities.tomato.plants).toBeGreaterThan(0));
