import { mkdir, readFile, writeFile, rename, readdir, stat, unlink, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { referencedPhotoIds } from '../src/core/fullbackup.ts';

export const DATA_DIR = process.env.DATA_DIR ?? join(process.cwd(), 'data');
const BACKUP_DIR = () => join(DATA_DIR, 'backups');

/**
 * Read a JSON file from DATA_DIR. A missing file gives `fallback`. A file that exists but can't be
 * read or parsed (locked by a sync client, half-written, corrupt) is retried for `critical` files
 * and then refuses to load: starting from defaults would overwrite the real data on the next save.
 * Caches just fall back.
 */
export async function readJson<T>(name: string, fallback: T, opts: { critical?: boolean } = {}): Promise<T> {
  const file = join(DATA_DIR, name);
  const tries = opts.critical ? 5 : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as T;
    } catch (e: any) {
      if (e?.code === 'ENOENT') return fallback;
      if (attempt >= tries) {
        if (opts.critical) throw new Error(`Can't read ${file} (${e?.message ?? e}). Fix or move the file, then restart — Jardin won't replace it with defaults.`);
        console.error(`Ignoring unreadable ${file}: ${e?.message ?? e}`);
        return fallback;
      }
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
}

const writing = new Map<string, Promise<void>>();

/** Atomic write (tmp + rename), serialised per file. */
export async function writeJson(name: string, value: unknown): Promise<void> {
  const prev = writing.get(name) ?? Promise.resolve();
  const next = prev.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });
    const tmp = join(DATA_DIR, `.${name}.tmp`);
    await writeFile(tmp, JSON.stringify(value, null, 2));
    await rename(tmp, join(DATA_DIR, name));
  });
  writing.set(name, next.catch(() => {}));
  return next;
}

// ---------- garden backups ----------

export interface BackupInfo {
  name: string;
  /** When the snapshot was taken (ISO). */
  at: string;
  reason: 'daily' | 'big-change' | 'overwrite';
  bytes: number;
}

const KEEP = 20;
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace(/[:T]/g, '-');

/** Snapshot the current garden.json into backups/ (null when there's no garden.json yet). */
export async function snapshotGarden(reason: BackupInfo['reason']): Promise<string | null> {
  const src = join(DATA_DIR, 'garden.json');
  try {
    await stat(src);
  } catch {
    return null;
  }
  await mkdir(BACKUP_DIR(), { recursive: true });
  const name = `garden-${stamp(new Date())}-${reason}.json`;
  await copyFile(src, join(BACKUP_DIR(), name));
  await pruneBackups();
  return name;
}

async function pruneBackups() {
  const files = (await readdir(BACKUP_DIR()).catch(() => [] as string[])).filter((f) => /^garden-.*\.json$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP))) await unlink(join(BACKUP_DIR(), f)).catch(() => {});
}

export async function listBackups(): Promise<BackupInfo[]> {
  const files = (await readdir(BACKUP_DIR()).catch(() => [] as string[])).filter((f) => /^garden-.*\.json$/.test(f));
  const out: BackupInfo[] = [];
  for (const name of files) {
    const m = name.match(/^garden-(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-([a-z-]+)\.json$/);
    if (!m) continue;
    const s = await stat(join(BACKUP_DIR(), name)).catch(() => null);
    out.push({ name, at: `${m[1]}T${m[2]}:${m[3]}:00Z`, reason: m[4] as BackupInfo['reason'], bytes: s?.size ?? 0 });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || b.name.localeCompare(a.name));
}

/** Sky photos any backup refers to; null when a backup can't be read, so the caller deletes nothing. */
export async function backupPhotoIds(): Promise<Set<string> | null> {
  const ids = new Set<string>();
  try {
    for (const f of await readdir(BACKUP_DIR())) {
      if (!/^garden-.*\.json$/.test(f)) continue;
      for (const id of referencedPhotoIds(JSON.parse(await readFile(join(BACKUP_DIR(), f), 'utf8')))) ids.add(id);
    }
  } catch (e: any) {
    if (e?.code !== 'ENOENT') return null;
  }
  return ids;
}

export async function readBackup(name: string): Promise<unknown> {
  if (!/^garden-[\w-]+\.json$/.test(name)) throw Object.assign(new Error('Bad backup name'), { status: 400 });
  try {
    return JSON.parse(await readFile(join(BACKUP_DIR(), name), 'utf8'));
  } catch {
    throw Object.assign(new Error('Backup not found'), { status: 404 });
  }
}
