// Sky photos (360° panoramas, downscaled in the browser) are JPEG files in DATA_DIR/photos. Deleting
// one moves it to photos/trash, so that undo, or restoring an older backup, can still bring it back.
import { mkdir, readFile, readdir, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isPhotoId } from '../../src/core/gardenfile/fullbackup.ts';
import { badRequest } from '../http/errors.ts';
import { replaceFile } from './files.ts';

/** A deleted photo is kept at least this long, and longer while a garden backup refers to it. */
const TRASH_DAYS = 30;

/** Undefined for "no such file"; anything else (locked, unreadable) is a real error. */
const ifPresent = <T>(p: Promise<T>): Promise<T | undefined> =>
  p.catch((e) => {
    if (e?.code === 'ENOENT') return undefined;
    throw e;
  });

function fileName(id: string) {
  if (!isPhotoId(id)) throw badRequest('Bad photo id');
  return id + '.jpg';
}

export type Photos = ReturnType<typeof createPhotos>;

export function createPhotos(dataDir: string) {
  const dir = join(dataDir, 'photos');
  const trash = join(dir, 'trash');
  let writes = 0;

  return {
    async save(id: string, data: Buffer) {
      const name = fileName(id);
      await mkdir(dir, { recursive: true });
      // Its own temporary file, so two uploads of one photo can't trip over each other.
      const tmp = join(dir, `.${name}.${++writes}.tmp`);
      await writeFile(tmp, data);
      await replaceFile(tmp, join(dir, name));
      await ifPresent(unlink(join(trash, name)));
    },

    /** The photo's bytes, from the trash if it was deleted; undefined when there is none. */
    async read(id: string): Promise<Buffer | undefined> {
      const name = fileName(id);
      return (await ifPresent(readFile(join(dir, name)))) ?? ifPresent(readFile(join(trash, name)));
    },

    async trash(id: string) {
      const name = fileName(id);
      const from = join(dir, name);
      if (!(await ifPresent(stat(from)))) return;
      await mkdir(trash, { recursive: true });
      // The retention window runs from now, not from when the photo was taken in.
      const now = new Date();
      await utimes(from, now, now);
      await rename(from, join(trash, name));
    },

    /** Bring deleted photos back (a garden that refers to them again has been saved). */
    async untrash(ids: string[]) {
      for (const id of ids.filter(isPhotoId)) {
        const to = join(dir, fileName(id));
        if (await ifPresent(stat(to))) continue;
        await ifPresent(rename(join(trash, fileName(id)), to));
      }
    },

    /** Remove trashed photos that are past the retention window and that nothing in `keep` refers to. */
    async purge(keep: Set<string>) {
      const cutoff = Date.now() - TRASH_DAYS * 86_400_000;
      for (const name of (await ifPresent(readdir(trash))) ?? []) {
        if (!name.endsWith('.jpg') || keep.has(name.slice(0, -4))) continue;
        const s = await ifPresent(stat(join(trash, name)));
        if (s && s.mtimeMs < cutoff) await ifPresent(unlink(join(trash, name)));
      }
    },
  };
}
