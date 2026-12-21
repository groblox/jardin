// The real server fed junk, and pointed at a Home Assistant that isn't there: clear 4xx/502 answers, no crash.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'jardin-input-'));
let proc: ChildProcess;
let base: string;
/** A port nothing is listening on. */
let deadPort: number;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });

const call = async (method: string, path: string, body?: string, headers: Record<string, string> = {}) => {
  const res = await fetch(base + path, { method, body, headers: { 'Content-Type': 'application/json', ...headers } });
  return { status: res.status, body: (await res.json()) as any };
};

beforeAll(async () => {
  const port = await freePort();
  deadPort = await freePort();
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dir, PORT: String(port) };
  for (const k of ['HA_URL', 'HA_TOKEN', 'SUPERVISOR_TOKEN', 'PUSHOVER_TOKEN', 'PUSHOVER_USER', 'HOST', 'JARDIN_TOKEN']) delete env[k];
  proc = spawn(process.execPath, ['server/index.ts'], { env, stdio: 'ignore' });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}, 20000);

afterAll(() => {
  proc?.kill();
  rmSync(dir, { recursive: true, force: true });
});

describe('junk requests', () => {
  it.each([
    ['POST', '/api/irrigation/bed_sample2/run'],
    ['POST', '/api/irrigation/bed_sample2/log'],
  ])('%s %s with a null body is a 400 about the minutes', async (method, path) => {
    const r = await call(method, path, 'null');
    expect(r.status).toBe(400);
    expect(r.body.error).toContain('Minutes');
  });

  it('refuses a damaged garden without touching the stored one', async () => {
    const before = (await call('GET', '/api/garden')).body;
    for (const beds of [[null], [{ id: 'x' }]]) {
      const r = await call('PUT', '/api/garden', JSON.stringify({ ...before, beds }), { 'X-Jardin-Base': before.updatedAt });
      expect(r.status).toBe(400);
      expect(r.body.error).toContain('Invalid garden');
    }
    expect((await call('GET', '/api/garden')).body).toEqual(before);
  });

  it.each([
    ['a number for the address', { url: 5 }],
    ['an address with no scheme', { url: 'homeassistant.local:8123', token: 't' }],
    ['a number for the token', { url: 'http://ha.invalid', token: 7 }],
  ])('refuses %s in the Home Assistant settings', async (_what, config) => {
    const r = await call('PUT', '/api/ha/config', JSON.stringify(config));
    expect(r.status).toBe(400);
    expect((await call('GET', '/api/ha/status')).body.mode).toBe('demo');
  });
});

describe('Home Assistant offline', () => {
  it('says so in words, on every route that needs it, and stays up', async () => {
    const url = `http://127.0.0.1:${deadPort}`;
    const saved = await call('PUT', '/api/ha/config', JSON.stringify({ url: `${url}/`, token: 'secret-token' }));
    expect(saved.body).toMatchObject({ mode: 'manual', ok: false, error: `Can’t reach Home Assistant at ${url}` });
    for (const [method, path, body] of [
      ['GET', '/api/ha/entities', undefined],
      ['GET', '/api/ha/history?entity=sensor.x&hours=24', undefined],
      ['POST', '/api/irrigation/bed_sample2/run', '{"minutes":1}'],
    ] as const) {
      const r = await call(method, path, body);
      expect(r.status).toBe(502);
      expect(r.body.error).toContain('Can’t reach Home Assistant');
      expect(r.body.error).not.toContain('secret-token');
    }
    expect((await call('GET', '/api/ha/value?entity=sensor.x')).body).toEqual({ value: null });
    expect((await call('GET', '/api/irrigation')).body.active).toEqual([]);
    expect((await call('GET', '/api/health')).status).toBe(200);
  }, 30000);
});
