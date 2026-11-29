// Who may talk to the real server: loopback-only by default, a Host-header guard against DNS
// rebinding, and an optional JARDIN_TOKEN (Bearer header or the session cookie from /api/login).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';

const TOKEN = 'correct-horse-battery-staple';
const procs: ChildProcess[] = [];
const dirs: string[] = [];

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });

async function start(extraEnv: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'jardin-access-'));
  dirs.push(dir);
  const port = await freePort();
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dir, PORT: String(port), ...extraEnv };
  for (const k of ['HA_URL', 'HA_TOKEN', 'SUPERVISOR_TOKEN', 'PUSHOVER_TOKEN', 'PUSHOVER_USER', 'HOST', 'JARDIN_TOKEN']) if (!(k in extraEnv)) delete env[k];
  const p = spawn(process.execPath, ['server/index.ts'], { env, stdio: 'ignore' });
  procs.push(p);
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return port;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

/** A request with full control of the headers (fetch won't let us set Host). */
const call = (port: number, method: string, path: string, headers: Record<string, string> = {}, body?: unknown) =>
  new Promise<{ status: number; body: any; setCookie: string[] }>((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = request({ host: '127.0.0.1', port, method, path, headers: { ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => {
        let parsed: any = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          /* not json */
        }
        resolve({ status: res.statusCode ?? 0, body: parsed, setCookie: [res.headers['set-cookie'] ?? []].flat() });
      });
    });
    req.on('error', reject);
    req.end(data);
  });

afterAll(() => {
  for (const p of procs) p.kill();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('no token (the default): this computer only', () => {
  let port: number;
  beforeAll(async () => {
    port = await start({});
  });

  it('answers a browser that addresses it as localhost or 127.0.0.1', async () => {
    expect((await call(port, 'GET', '/api/garden', { Host: `localhost:${port}` })).status).toBe(200);
    expect((await call(port, 'GET', '/api/garden', { Host: `127.0.0.1:${port}` })).status).toBe(200);
    expect((await call(port, 'GET', '/api/garden', { Host: `[::1]:${port}` })).status).toBe(200);
  });

  it('accepts a request under any Host name (e.g. the Tailscale address) — the DNS-rebinding check was removed on purpose', async () => {
    const r = await call(port, 'GET', '/api/garden', { Host: `100.64.0.1:${port}` });
    expect(r.status).not.toBe(403);
    expect(r.status).not.toBe(401);
    const h = await call(port, 'GET', '/api/health', { Host: 'evil.example.com' });
    expect(h.status).toBe(200);
    expect(h.body.authRequired).toBe(false);
  });

  it('listens on the loopback interface only, not on this machine’s LAN address', async () => {
    const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
    if (!lan) return; // no network interface to try (CI sandbox)
    const reached = await new Promise<boolean>((resolve) => {
      const req = request({ host: lan.address, port, path: '/api/health', timeout: 2000 }, (res) => {
        res.resume();
        resolve(true);
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(false));
      req.end();
    });
    expect(reached).toBe(false);
  });
});

describe('JARDIN_TOKEN', () => {
  let port: number;
  beforeAll(async () => {
    port = await start({ JARDIN_TOKEN: TOKEN });
  });

  it('keeps /api/health open and says a token is needed', async () => {
    const h = await call(port, 'GET', '/api/health');
    expect(h.status).toBe(200);
    expect(h.body).toMatchObject({ ok: true, authRequired: true });
  });

  it('turns away every other API call without it', async () => {
    for (const [m, p] of [['GET', '/api/garden'], ['GET', '/api/photos/abcd.jpg'], ['GET', '/api/backups'], ['POST', '/api/irrigation/x/stop'], ['PUT', '/api/garden']]) {
      const r = await call(port, m, p, {}, m === 'GET' ? undefined : {});
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.body).toMatchObject({ auth: true });
    }
  });

  it('accepts the token as a Bearer header, and nothing else that looks close', async () => {
    expect((await call(port, 'GET', '/api/garden', { Authorization: `Bearer ${TOKEN}` })).status).toBe(200);
    expect((await call(port, 'GET', '/api/garden', { Authorization: `Bearer ${TOKEN}x` })).status).toBe(401);
    expect((await call(port, 'GET', '/api/garden', { Authorization: TOKEN })).status).toBe(401);
    expect((await call(port, 'GET', '/api/garden', { Cookie: 'jardin_session=' + TOKEN })).status).toBe(401);
  });

  it('signs in with the token and then works on the cookie it gets', async () => {
    const bad = await call(port, 'POST', '/api/login', {}, { token: 'nope' });
    expect(bad.status).toBe(401);
    expect(bad.setCookie).toEqual([]);
    const ok = await call(port, 'POST', '/api/login', {}, { token: TOKEN });
    expect(ok.status).toBe(200);
    expect(ok.setCookie).toHaveLength(1);
    const cookie = ok.setCookie[0];
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).not.toContain(TOKEN); // the cookie is derived from the token, never the token itself
    const pair = cookie.split(';')[0];
    expect((await call(port, 'GET', '/api/garden', { Cookie: pair })).status).toBe(200);
    expect((await call(port, 'GET', '/api/garden', { Cookie: `other=1; ${pair}` })).status).toBe(200);
    // Images load with the cookie too (an <img> can't send a header): 404 = got past the sign-in check
    expect((await call(port, 'GET', '/api/photos/abcd.jpg', { Cookie: pair })).status).toBe(404);
  });

  it('slows down guessing: ten wrong tries a minute, then 429 — even for the right token', async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await call(port, 'POST', '/api/login', {}, { token: 'wrong' + i })).status;
    expect(last).toBe(429);
    expect((await call(port, 'POST', '/api/login', {}, { token: TOKEN })).status).toBe(429);
    // A signed-in session (or the Bearer header) is not affected
    expect((await call(port, 'GET', '/api/garden', { Authorization: `Bearer ${TOKEN}` })).status).toBe(200);
  });
});
