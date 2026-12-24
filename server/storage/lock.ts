// One server per data folder. Two servers on the same DATA_DIR overwrite each other's garden.json and
// can both open the same valves, so the first one takes `server.lock` (pid + port) and a second one
// refuses to start, naming the first.
//
// A leftover lock never blocks a start: it only counts when its pid is alive AND that process still
// answers on its port (or started in the last 30 s, so a server that is still booting is respected).
// That also covers a data folder that is synced to another PC, and a container whose pid 1 is reused.
import { mkdir, open, readFile, rm } from 'node:fs/promises';
import { rmSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';

export interface LockInfo {
  pid: number;
  port: number;
  startedAt: string;
}

export class LockHeldError extends Error {
  holder: LockInfo;
  file: string;
  constructor(holder: LockInfo, file: string) {
    super(
      `Another Jardin server is already using this data folder (pid ${holder.pid}, port ${holder.port}, started ${holder.startedAt}).\n` +
        `Two servers on one folder overwrite each other's data and can both drive the valves. Use that one (http://localhost:${holder.port}), ` +
        `or stop it first. If it is not really running, delete ${file} and start again.`,
    );
    this.holder = holder;
    this.file = file;
  }
}

const STARTING_GRACE_MS = 30_000;

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === 'EPERM'; // exists, but not ours to signal
  }
};

/** Does something on this port answer like a Jardin server? */
const answersHealth = (port: number) =>
  new Promise<boolean>((resolve) => {
    const req = request({ host: '127.0.0.1', port, path: '/api/health', timeout: 1500 }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(text)?.ok === true);
        } catch {
          resolve(false);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
    req.end();
  });

async function liveHolder(info: Partial<LockInfo> | null): Promise<LockInfo | null> {
  if (!info || !Number.isInteger(info.pid) || !Number.isInteger(info.port)) return null;
  const holder = info as LockInfo;
  if (holder.pid === process.pid || !isAlive(holder.pid)) return null;
  if (await answersHealth(holder.port)) return holder;
  const age = Date.now() - Date.parse(holder.startedAt);
  return age >= 0 && age < STARTING_GRACE_MS ? holder : null;
}

let held: string | null = null;

/** Take the lock for `dir`, or throw `LockHeldError` naming the server that has it. */
export async function acquireLock(dir: string, port: number): Promise<void> {
  const file = join(dir, 'server.lock');
  await mkdir(dir, { recursive: true });
  const mine: LockInfo = { pid: process.pid, port, startedAt: new Date().toISOString() };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fh = await open(file, 'wx'); // fails if it exists: atomic, so two starts can't both win
      await fh.writeFile(JSON.stringify(mine));
      await fh.close();
      held = file;
      return;
    } catch (e: any) {
      if (e?.code !== 'EEXIST') throw e;
    }
    let info: Partial<LockInfo> | null = null;
    try {
      info = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      /* unreadable or half-written: treated as stale below */
    }
    const holder = await liveHolder(info);
    if (holder) throw new LockHeldError(holder, file);
    await rm(file, { force: true });
  }
  throw new Error(`Couldn't take the lock ${file}; another server may be starting at the same moment. Try again.`);
}

/** Remove the lock if this process holds it (also called on exit). */
export function releaseLock(): void {
  if (!held) return;
  try {
    // Only delete our own: a stale-lock takeover by another server must not lose its lock to us.
    if (JSON.parse(readFileSync(held, 'utf8'))?.pid === process.pid) rmSync(held, { force: true });
  } catch {
    /* already gone */
  }
  held = null;
}
