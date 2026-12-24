// Snapshots of garden.json in data/backups. The newest twenty are kept.
import { constants, copyFile, mkdir, readFile, readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { referencedPhotoIds } from '../../src/core/gardenfile/fullbackup.ts';
import { badRequest, notFound } from '../http/errors.ts';

export type BackupReason = 'daily' | 'big-change' | 'overwrite' | 'repair';

export interface BackupInfo {
  name: string;
  /** When the snapshot was taken (ISO). */
  at: string;
  reason: BackupReason;
  bytes: number;
}

const KEEP = 20;
const isBackup = (f: string) => /^garden-.*\.json$/.test(f);
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 23).replace(/[:T.]/g, '-');

export type Backups = ReturnType<typeof createBackups>;

export function createBackups(dataDir: string) {
  const dir = join(dataDir, 'backups');
  const names = async () => (await readdir(dir).catch(() => [] as string[])).filter(isBackup);

  return {
    /** Copy the current garden.json (null when there isn't one yet). */
    async snapshot(reason: BackupReason): Promise<string | null> {
      const src = join(dataDir, 'garden.json');
      if (!(await stat(src).catch(() => null))) return null;
      await mkdir(dir, { recursive: true });
      // Every snapshot is a version of its own, so one never takes the name of another.
      let name = '';
      for (let at = Date.now(); !name; at++) {
        const free = `garden-${stamp(at)}-${reason}.json`;
        await copyFile(src, join(dir, free), constants.COPYFILE_EXCL).then(() => (name = free), (e) => {
          if (e?.code !== 'EEXIST') throw e;
        });
      }
      const files = (await names()).sort();
      for (const f of files.slice(0, Math.max(0, files.length - KEEP))) await unlink(join(dir, f)).catch(() => {});
      return name;
    },

    async list(): Promise<BackupInfo[]> {
      const out: BackupInfo[] = [];
      for (const name of await names()) {
        // Earlier versions wrote the time to the minute.
        const m = name.match(/^garden-(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})(?:-(\d{2})-(\d{3}))?-([a-z-]+)\.json$/);
        if (!m) continue;
        const s = await stat(join(dir, name)).catch(() => null);
        out.push({ name, at: `${m[1]}T${m[2]}:${m[3]}:${m[4] ?? '00'}.${m[5] ?? '000'}Z`, reason: m[6] as BackupReason, bytes: s?.size ?? 0 });
      }
      return out.sort((a, b) => b.at.localeCompare(a.at) || b.name.localeCompare(a.name));
    },

    async read(name: string): Promise<unknown> {
      if (!/^garden-[\w-]+\.json$/.test(name)) throw badRequest('Bad backup name');
      try {
        return JSON.parse(await readFile(join(dir, name), 'utf8'));
      } catch {
        throw notFound('Backup not found');
      }
    },

    /** Sky photos any backup refers to; null when a backup can't be read, so the caller deletes nothing. */
    async photoIds(): Promise<Set<string> | null> {
      const ids = new Set<string>();
      try {
        for (const f of await names()) for (const id of referencedPhotoIds(JSON.parse(await readFile(join(dir, f), 'utf8')))) ids.add(id);
      } catch {
        return null;
      }
      return ids;
    },
  };
}
