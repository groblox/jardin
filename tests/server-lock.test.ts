// One server per data folder: the lock file, and what counts as a stale one.
import { describe, it, expect, afterEach } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireLock, releaseLock, LockHeldError } from '../server/storage/lock.ts';

const dirs: string[] = [];
const servers: Server[] = [];
const procs: ChildProcess[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'jardin-lock-'));
  dirs.push(d);
  return d;
};
const lockFile = (d: string) => join(d, 'server.lock');
const writeLock = (d: string, info: object) => writeFileSync(lockFile(d), JSON.stringify(info));
const old = new Date(Date.now() - 3600_000).toISOString();

/** A stand-in for a running Jardin server: answers /api/health on a free port. */
const fakeServer = () =>
  new Promise<number>((resolve) => {
    const s = createServer((_req, res) => res.end(JSON.stringify({ ok: true }))).listen(0, '127.0.0.1', () => {
      servers.push(s);
      resolve((s.address() as { port: number }).port);
    });
  });
const freePort = async () => {
  const port = await fakeServer();
  await new Promise((r) => servers.pop()!.close(r));
  return port;
};

afterEach(() => {
  releaseLock();
  for (const s of servers.splice(0)) s.close();
  for (const p of procs.splice(0)) p.kill();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('server.lock', () => {
  it('is taken, holds our pid and port, and is removed on release', async () => {
    const d = tmp();
    await acquireLock(d, 8123);
    expect(JSON.parse(readFileSync(lockFile(d), 'utf8'))).toMatchObject({ pid: process.pid, port: 8123 });
    releaseLock();
    expect(existsSync(lockFile(d))).toBe(false);
  });

  it('refuses a second server while the first is alive and answering, and names it', async () => {
    const d = tmp();
    const port = await fakeServer();
    writeLock(d, { pid: process.ppid, port, startedAt: old }); // our parent: a live process that is not us
    const err = await acquireLock(d, 8124).catch((e) => e);
    expect(err).toBeInstanceOf(LockHeldError);
    expect(err.message).toContain(`pid ${process.ppid}`);
    expect(err.message).toContain(`port ${port}`);
    expect(JSON.parse(readFileSync(lockFile(d), 'utf8')).pid).toBe(process.ppid); // theirs is untouched
  });

  it('respects a server that is still starting (alive, not answering yet, started moments ago)', async () => {
    const d = tmp();
    writeLock(d, { pid: process.ppid, port: await freePort(), startedAt: new Date().toISOString() });
    expect(await acquireLock(d, 8125).catch((e) => e)).toBeInstanceOf(LockHeldError);
  });

  it('takes over a stale lock: dead pid, a live pid that no longer answers, our own pid, or junk', async () => {
    const deadPid = 2 ** 22 + 12345; // beyond any real pid
    for (const stale of [
      { pid: deadPid, port: await fakeServer(), startedAt: old },
      { pid: process.ppid, port: await freePort(), startedAt: old },
      { pid: process.pid, port: 1, startedAt: old },
      'not json',
    ]) {
      const d = tmp();
      if (typeof stale === 'string') writeFileSync(lockFile(d), stale);
      else writeLock(d, stale);
      await acquireLock(d, 8126);
      expect(JSON.parse(readFileSync(lockFile(d), 'utf8')).pid).toBe(process.pid);
      releaseLock();
    }
  });

  it('keeps a second real server from starting on the same folder (and a stale lock does not block one)', async () => {
    const d = tmp();
    const start = (port: number) => {
      const p = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, DATA_DIR: d, PORT: String(port), HA_URL: '', HA_TOKEN: '', SUPERVISOR_TOKEN: '', PUSHOVER_TOKEN: '', PUSHOVER_USER: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
      procs.push(p);
      let out = '';
      p.stdout!.on('data', (c) => (out += c));
      p.stderr!.on('data', (c) => (out += c));
      return { p, out: () => out };
    };
    const up = async (port: number) => {
      for (let i = 0; i < 100; i++) {
        try {
          if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return true;
        } catch {
          /* not yet */
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      return false;
    };
    const portA = await freePort();
    const portB = await freePort();
    const a = start(portA);
    expect(await up(portA)).toBe(true);
    const b = start(portB);
    const code = await new Promise<number | null>((resolve) => b.p.on('exit', resolve));
    expect(code).toBe(1);
    expect(b.out()).toContain(`already using this data folder (pid ${a.p.pid}, port ${portA}`);
    expect((await fetch(`http://127.0.0.1:${portA}/api/health`)).ok).toBe(true); // the first one is unharmed
    // A hard kill leaves the lock behind; the next start must not be blocked by it.
    a.p.kill('SIGKILL');
    await new Promise((r) => a.p.on('exit', r));
    const c = start(portB);
    expect(await up(portB)).toBe(true);
    expect(JSON.parse(readFileSync(lockFile(d), 'utf8')).pid).toBe(c.p.pid);
  }, 30000);
});
