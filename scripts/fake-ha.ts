// A small stand-in for Home Assistant's REST API: the tests use it, and it can run on its own.
//
//   node scripts/fake-ha.ts                       # listens on :8123, token "testtoken"
//   HA_URL=http://localhost:8123 HA_TOKEN=testtoken PORT=8788 DATA_DIR=/tmp/jardin-test node server/index.ts
//   curl -H 'Authorization: Bearer testtoken' localhost:8123/__log   # every request Jardin made
//
// It has a soil probe, a valve of each kind, and a lock, a camera and a person that Jardin must leave alone.
// FAKE_HA_SENSOR_AGE_HOURS=30 makes the probe look like it last reported that long ago (a dead probe).
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export interface FakeState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_reported?: string;
}

export interface FakeHaOptions {
  token?: string;
  now?: () => number;
  sensorAgeHours?: number;
}

export function createFakeHa({ token = 'testtoken', now = Date.now, sensorAgeHours = 0 }: FakeHaOptions = {}) {
  const make = (entity_id: string, state: string, friendly_name: string, attributes = {}): [string, FakeState] => [entity_id, { entity_id, state, attributes: { friendly_name, ...attributes } }];
  const states = new Map<string, FakeState>([
    make('sensor.bed_moisture', '22.5', 'Bed moisture', { unit_of_measurement: '%', device_class: 'moisture' }),
    make('switch.bed_valve', 'off', 'Bed valve'),
    make('valve.bed', 'closed', 'Bed valve (motor)'),
    make('input_boolean.bed', 'off', 'Bed helper'),
    make('lock.front_door', 'locked', 'Front door'),
    make('camera.porch', 'idle', 'Porch camera'),
    make('person.gardener', 'home', 'Gardener'),
  ]);
  const ha = {
    states,
    /** Services called, as "domain.service entity_id". */
    calls: [] as { service: string; data: Record<string, unknown> }[],
    offline: false,
    /** Do what is asked, then answer 500 to every service call that opens something. */
    failAfterOpening: false,
    isOn: (id: string) => ['on', 'open'].includes(states.get(id)?.state ?? ''),

    answer(method: string, path: string, body: string, authorization: string | undefined): { status: number; json: unknown } {
      if (authorization !== `Bearer ${token}`) return { status: 401, json: { message: 'unauthorized' } };
      const stamped = (s: FakeState) => (s.entity_id.startsWith('sensor.') ? { ...s, last_reported: s.last_reported ?? new Date(now() - sensorAgeHours * 3_600_000).toISOString() } : s);
      if (path === '/api/config') return { status: 200, json: { version: 'fake-2026.11' } };
      if (path === '/api/states') return { status: 200, json: [...states.values()].map(stamped) };
      const one = /^\/api\/states\/([^/?]+)$/.exec(path)?.[1];
      if (one) {
        const id = decodeURIComponent(one);
        if (method === 'POST') states.set(id, { entity_id: id, ...JSON.parse(body) });
        const s = states.get(id);
        return s ? { status: 200, json: stamped(s) } : { status: 404, json: { message: 'Entity not found.' } };
      }
      const call = /^\/api\/services\/(\w+)\/(\w+)$/.exec(path);
      if (call && method === 'POST') {
        const [, domain, service] = call;
        const data = JSON.parse(body || '{}') as Record<string, unknown>;
        ha.calls.push({ service: `${domain}.${service}`, data });
        const target = states.get(String(data.entity_id));
        const opening = /^(turn_on|open_valve)$/.test(service);
        if (target && opening) target.state = domain === 'valve' ? 'open' : 'on';
        if (target && /^(turn_off|close_valve)$/.test(service)) target.state = domain === 'valve' ? 'closed' : 'off';
        return opening && ha.failAfterOpening ? { status: 500, json: { message: 'Something broke after the valve opened' } } : { status: 200, json: [] };
      }
      if (path.startsWith('/api/history/period/')) return { status: 200, json: [[]] };
      return { status: 404, json: {} };
    },
  };
  return ha;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.FAKE_HA_PORT ?? 8123);
  const ha = createFakeHa({ token: process.env.FAKE_HA_TOKEN, sensorAgeHours: Number(process.env.FAKE_HA_SENSOR_AGE_HOURS ?? 0) });
  const log: string[] = [];
  createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const { url = '/', method = 'GET' } = req;
    if (url !== '/__log') log.push(`${new Date().toISOString()} ${method} ${url} ${body}`);
    const { status, json } = url === '/__log' ? { status: 200, json: log } : ha.answer(method, url, body, req.headers.authorization);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(json, null, 2));
  }).listen(port, () => console.log(`Fake Home Assistant on :${port}`));
}
