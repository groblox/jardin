// The garden: the one file that matters. Holds the current version, refuses a save based on an old one, and
// keeps a snapshot before anything that could hurt.
import type { Garden } from '../../src/core/model/types.ts';
import { referencedPhotoIds } from '../../src/core/gardenfile/fullbackup.ts';
import { migrateGarden } from '../../src/core/gardenfile/migrate.ts';
import { gardenProblem } from '../../src/core/gardenfile/problems.ts';
import { repairGarden } from '../../src/core/gardenfile/repair.ts';
import { sampleGarden } from '../../src/core/gardenfile/sample.ts';
import { valveProblem } from '../../src/core/water/valves.ts';
import { HttpError, badRequest, messageOf } from '../http/errors.ts';
import type { Backups } from './backups.ts';
import type { JsonFiles } from './files.ts';
import type { Photos } from './photos.ts';

const FILE = 'garden.json';
const BIG_CHANGE_EVERY_MS = 5 * 60_000;

const sizeOf = (g: Garden) => ({
  beds: g.beds.length,
  plantings: g.beds.reduce((s, b) => s + b.plantings.length, 0),
  journal: g.journal.length,
  obstacles: g.site.obstacles.length,
  boundary: g.site.boundary?.length ? 1 : 0,
});

/** A save that drops beds, things on the map, the lot outline, or many plantings or journal entries. */
function losesALot(from: Garden, to: Garden): boolean {
  const a = sizeOf(from);
  const b = sizeOf(to);
  return b.beds < a.beds || b.obstacles < a.obstacles || b.boundary < a.boundary || b.plantings < a.plantings - 10 || b.journal < a.journal - 5;
}

export interface SaveOptions {
  /** The version the change was made to. */
  base?: string;
  /** Replace whatever is there; the other version is backed up first. */
  overwrite?: boolean;
}

export type GardenStore = Awaited<ReturnType<typeof openGardenStore>>;

export async function openGardenStore({ files, backups, photos }: { files: JsonFiles; backups: Backups; photos: Photos }) {
  let garden = await load();
  let lastDailyBackup = (await backups.list()).find((b) => b.reason === 'daily')?.at.slice(0, 10) ?? '';
  let lastBigBackup = 0;
  let queue: Promise<unknown> = Promise.resolve();

  async function load(): Promise<Garden> {
    const saved = await files.read<unknown>(FILE, null, { critical: true });
    if (saved === null) return sampleGarden();
    const opened = repairGarden(saved);
    if (!opened) throw new Error(`${files.dir}/${FILE} is not a Jardin garden (${gardenProblem(saved)}). Fix or move the file, then restart — Jardin won't replace it with defaults.`);
    if (opened.notes.length) {
      const copy = await backups.snapshot('repair');
      console.warn(`${FILE} needed repair. The original is kept as backups/${copy}.\n- ${opened.notes.join('\n- ')}`);
    }
    // Saves must name the version they are based on, so every garden needs one (very old files have none).
    return opened.garden.updatedAt ? opened.garden : { ...opened.garden, updatedAt: '1970-01-01T00:00:00.000Z' };
  }

  /**
   * A snapshot before the first save of each day, and before a save that loses a lot. At most one of the
   * latter every five minutes, so deleting things one by one doesn't push the daily ones out of the twenty
   * that are kept (the first already has everything from before).
   */
  async function backupBefore(next: Garden) {
    const big = losesALot(garden, next) && Date.now() - lastBigBackup > BIG_CHANGE_EVERY_MS;
    const day = new Date().toISOString().slice(0, 10);
    if (!big && lastDailyBackup === day) return;
    // null = nothing on disk yet (a fresh install): try again on the next save.
    const made = await backups.snapshot(big ? 'big-change' : 'daily');
    if (made && big) lastBigBackup = Date.now();
    else if (made) lastDailyBackup = day;
  }

  async function save(value: unknown, { base, overwrite }: SaveOptions): Promise<{ ok: true; updatedAt: string }> {
    const problem = gardenProblem(value);
    if (problem) throw badRequest(`Invalid garden: ${problem}`);
    const { updatedAt } = garden;
    if (!base && !overwrite)
      throw new HttpError(428, 'Saving needs the version it is based on (X-Jardin-Base), or X-Jardin-Overwrite to replace the garden outright', { needsBase: true, updatedAt });
    if (base && base !== updatedAt) throw new HttpError(409, 'The garden was changed on another device', { conflict: true, updatedAt });

    const next = { ...migrateGarden(value as Garden), updatedAt: newVersion() };
    const badValve = valveProblem(next, garden);
    if (badValve) throw badRequest(badValve);

    await (overwrite ? backups.snapshot('overwrite') : backupBefore(next)).catch((e) => console.error('Backup failed:', messageOf(e)));
    // Photos this save brings back (undo, a restored backup) come out of the trash.
    const had = new Set(referencedPhotoIds(garden));
    await photos.untrash(referencedPhotoIds(next).filter((id) => !had.has(id))).catch((e) => console.error('Restoring a photo failed:', messageOf(e)));
    await files.write(FILE, next);
    garden = next;
    return { ok: true, updatedAt: next.updatedAt };
  }

  /** Two saves in the same millisecond still get different versions. */
  function newVersion(): string {
    const now = Date.now();
    const last = Date.parse(garden.updatedAt);
    return new Date(now === last ? now + 1 : now).toISOString();
  }

  return {
    current: () => garden,
    /** One at a time, so two saves based on the same version can't both win. */
    save(value: unknown, opts: SaveOptions) {
      const result = queue.then(() => save(value, opts));
      queue = result.catch(() => {});
      return result;
    },
  };
}
