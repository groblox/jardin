// Sky photos (360° panoramas, downscaled in the browser) are JPEG files in DATA_DIR/photos. Deleting
// one moves it to photos/trash, so that undo, or restoring an older backup, can still bring it back.
import { mkdir, readFile, readdir, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isPhotoId } from '../src/core/fullbackup.ts';
import { DATA_DIR } from './store.ts';

/** A deleted photo is kept at least this long, and longer while a garden backup refers to it. */
export const TRASH_DAYS = 30;

const PHOTO_DIR = () => join(DATA_DIR, 'photos');
const TRASH_DIR = () => join(PHOTO_DIR(), 'trash');

function fileName(id: string) {
  if (!isPhotoId(id)) throw Object.assign(new Error('Bad photo id'), { status: 400 });
  return id + '.jpg';
}

/** Undefined for "no such file"; anything else (locked, unreadable) is a real error. */
const ifPresent = <T>(p: Promise<T>): Promise<T | undefined> =>
  p.catch((e) => {
    if (e?.code === 'ENOENT') return undefined;
    throw e;
  });

let writes = 0;

export async function savePhoto(id: string, data: Buffer) {
  const name = fileName(id);
  await mkdir(PHOTO_DIR(), { recursive: true });
  // Its own temporary file, so two uploads of one photo can't trip over each other.
  const tmp = join(PHOTO_DIR(), `.${name}.${++writes}.tmp`);
  await writeFile(tmp, data);
  await rename(tmp, join(PHOTO_DIR(), name));
  await ifPresent(unlink(join(TRASH_DIR(), name)));
}

/** The photo's bytes, from the trash if it was deleted; undefined when there is none. */
export async function readPhoto(id: string): Promise<Buffer | undefined> {
  const name = fileName(id);
  return (await ifPresent(readFile(join(PHOTO_DIR(), name)))) ?? ifPresent(readFile(join(TRASH_DIR(), name)));
}

export async function trashPhoto(id: string) {
  const name = fileName(id);
  const from = join(PHOTO_DIR(), name);
  if (!(await ifPresent(stat(from)))) return;
  await mkdir(TRASH_DIR(), { recursive: true });
  // The retention window runs from now, not from when the photo was taken in.
  const now = new Date();
  await utimes(from, now, now);
  await rename(from, join(TRASH_DIR(), name));
}

/** Bring deleted photos back (a garden that refers to them again has been saved). */
export async function untrashPhotos(ids: string[]) {
  for (const id of ids.filter(isPhotoId)) {
    const to = join(PHOTO_DIR(), fileName(id));
    if (await ifPresent(stat(to))) continue;
    await ifPresent(rename(join(TRASH_DIR(), fileName(id)), to));
  }
}

/** Remove trashed photos that are past the retention window and that nothing in `keep` refers to. */
export async function purgeTrash(keep: Set<string>) {
  const files = (await ifPresent(readdir(TRASH_DIR()))) ?? [];
  const cutoff = Date.now() - TRASH_DAYS * 86_400_000;
  for (const name of files) {
    if (!name.endsWith('.jpg') || keep.has(name.slice(0, -4))) continue;
    const s = await ifPresent(stat(join(TRASH_DIR(), name)));
    if (s && s.mtimeMs < cutoff) await ifPresent(unlink(join(TRASH_DIR(), name)));
  }
}
