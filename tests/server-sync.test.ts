// The real server on a throw-away DATA_DIR: saves that would overwrite another device's work are
// refused (409), automatic backups before risky saves, the backups API, and malformed bodies → 400.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { request } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Garden } from '../src/core/model/types.ts';
import { missingServerFeatures } from '../src/core/shared/serverFeatures.ts';

const dir = mkdtempSync(join(tmpdir(), 'jardin-sync-'));
const port = 18000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}/api/`;
let proc: ChildProcess;

const get = async (p: string) => {
  const r = await fetch(base + p);
  return { status: r.status, body: await r.json() };
};
/** A save exactly as given: no version header unless the caller adds one. */
const putBare = async (g: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(base + 'garden', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof g === 'string' ? g : JSON.stringify(g) });
  return { status: r.status, body: await r.json() };
};
/** A well-behaved client's save: based on the server's current version unless told otherwise. */
const put = async (g: unknown, headers: Record<string, string> = {}) => {
  const hasVersion = Object.keys(headers).some((k) => /^x-jardin-(base|overwrite)$/i.test(k));
  return putBare(g, hasVersion ? headers : { ...headers, 'X-Jardin-Base': (await get('garden/version')).body.updatedAt });
};

beforeAll(async () => {
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dir, PORT: String(port) };
  for (const k of ['HA_URL', 'HA_TOKEN', 'SUPERVISOR_TOKEN', 'PUSHOVER_TOKEN', 'PUSHOVER_USER']) delete env[k];
  proc = spawn(process.execPath, ['server/index.ts'], { env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + 'health')).ok) return;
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

describe('garden saves across devices', () => {
  it('lists its features at /api/health, all of which the page expects', async () => {
    const { status, body } = await get('health');
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(new Date(body.startedAt).getTime()).toBeGreaterThan(0);
    expect(missingServerFeatures(body)).toEqual([]);
    // …and each advertised feature really is there (the version endpoint is what "garden-version" promises)
    expect((await get('garden/version')).status).toBe(200);
  });

  it('refuses a save based on an old version, accepts one based on the current version', async () => {
    const { body: g } = await get('garden');
    const v0 = g.updatedAt as string;
    const a = await put(g, { 'X-Jardin-Base': v0 });
    expect(a.status).toBe(200);
    expect(a.body.updatedAt).not.toBe(v0);
    // A second device still on v0 must not silently overwrite the first one's save.
    const b = await put({ ...g, site: { ...g.site, name: 'Other device' } }, { 'X-Jardin-Base': v0 });
    expect(b.status).toBe(409);
    expect(b.body).toMatchObject({ conflict: true, updatedAt: a.body.updatedAt });
    expect((await get('garden/version')).body.updatedAt).toBe(a.body.updatedAt);
    expect((await get('garden')).body.site.name).toBe(g.site.name);
  });

  it('refuses a save that names no version, unless it says it means to overwrite', async () => {
    const { body: g } = await get('garden');
    const refused = await putBare(g);
    expect(refused.status).toBe(428);
    expect(refused.body).toMatchObject({ needsBase: true });
    expect((await putBare(g, { 'X-Jardin-Base': '' })).status).toBe(428);
    // (An explicit X-Jardin-Overwrite save is accepted: see the "Keep mine" test below.)
  });

  it('answers 400 for a body that is not JSON or not a garden', async () => {
    expect((await put('{"beds": [')).status).toBe(400);
    expect((await put({ hello: 1 })).status).toBe(400);
  });
});

describe('malformed requests', () => {
  // Sent as-is (fetch would tidy the path). These used to throw outside any handler and take the
  // whole server down, valve shut-off timers included.
  const raw = (path: string) =>
    new Promise<number>((resolve, reject) => {
      request({ host: '127.0.0.1', port, path }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).on('error', reject).end();
    });

  it('answers a path that is not a URL, or has a broken escape, and keeps running', async () => {
    expect(await raw('//')).toBeLessThan(500);
    expect(await raw('//api/health')).toBe(200);
    expect(await raw('/api/backups/%E0%A4%A')).toBe(400);
    expect((await get('health')).status).toBe(200);
  });
});

describe('automatic backups', () => {
  it('snapshots before the first save of the day and before deleting a bed', async () => {
    const { body: g } = await get('garden');
    // garden.json exists by now (earlier saves), so this save is the day's first snapshot.
    expect((await put(g)).status).toBe(200);
    expect((await put({ ...g, beds: g.beds.slice(1) })).status).toBe(200);
    const { body: list } = await get('backups');
    expect(list.map((b: { reason: string }) => b.reason).sort()).toEqual(['big-change', 'daily']);
    const big = list.find((b: { reason: string }) => b.reason === 'big-change');
    const snap = (await get(`backups/${big.name}`)).body as Garden;
    expect(snap.beds.length).toBe(g.beds.length); // the copy from *before* the bed was deleted
  });

  it('always keeps the version a "Keep mine" save replaces, and keeps the newest 20', async () => {
    mkdirSync(join(dir, 'backups'), { recursive: true });
    for (let i = 1; i <= 25; i++) writeFileSync(join(dir, 'backups', `garden-2020-01-${String(i).padStart(2, '0')}-00-00-daily.json`), '{}');
    const { body: g } = await get('garden');
    expect((await put(g, { 'X-Jardin-Overwrite': '1' })).status).toBe(200);
    const { body: list } = await get('backups');
    // 25 old + daily + big-change + overwrite = 28 → the 8 oldest go; the real snapshots all stay.
    expect(list.length).toBe(20);
    expect(list.map((b: { reason: string }) => b.reason)).toEqual(expect.arrayContaining(['overwrite', 'big-change', 'daily']));
    const old = readdirSync(join(dir, 'backups')).filter((f) => f.startsWith('garden-2020-')).sort();
    expect(old.length).toBe(17);
    expect(old[0]).toBe('garden-2020-01-09-00-00-daily.json');
  });

  it('rejects backup names that try to leave the backups folder', async () => {
    expect((await get(`backups/${encodeURIComponent('../garden.json')}`)).status).toBe(400);
    expect((await get('backups/garden-1999-01-01-00-00-daily.json')).status).toBe(404);
  });
});
