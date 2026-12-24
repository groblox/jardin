// Backup files. A *full* backup is one self-contained JSON file: the garden plus every sky photo it
// refers to, as base64 JPEG under its id. A *garden* backup (also what older versions downloaded) is
// the garden alone. Neither ever carries Home Assistant or notification settings.
import type { Garden } from '../model/types.ts';
import { gardenProblem } from './problems.ts';

export const FULL_BACKUP_FORMAT = 'jardin-full-backup';
/** The largest request body the server accepts (the server imports this, so the two can't drift). */
export const MAX_REQUEST_BYTES = 25_000_000;
/** A backup file is read into one string, which browsers cap at a little over this. */
export const MAX_BACKUP_FILE_BYTES = 500_000_000;

/** Photo ids name files on the server, so nothing that could leave the photos folder is allowed. */
export const isPhotoId = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9_-]{4,64}$/i.test(id);

/** Well-formed base64 whose bytes start like a JPEG (FF D8 FF). */
export const isJpegBase64 = (data: unknown): data is string =>
  typeof data === 'string' && data.length % 4 === 0 && data.startsWith('/9j/') && /^[A-Za-z0-9+/]+={0,2}$/.test(data);

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** The sky photo ids a garden refers to. Takes anything, as server backups are only known to be JSON. */
export function referencedPhotoIds(garden: unknown): string[] {
  const list = (garden as Garden | null | undefined)?.site?.skyPhotos;
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((p) => p?.id).filter((id): id is string => typeof id === 'string'))];
}

// Named one by one, so nothing else that ends up in a stored garden is exported with it. The type
// makes a new Garden field a compile error here until it is listed (or deliberately left out).
const EXPORTED: Record<Exclude<keyof Garden, 'notify'>, true> = {
  version: true, setup: true, site: true, beds: true, journal: true, seeds: true,
  sensors: true, probeDryBelow: true, agendaMarks: true, household: true, updatedAt: true,
};

/** The garden as it goes into a backup file: everything but the notification settings. */
export function exportableGarden(g: Garden): Omit<Garden, 'notify'> {
  return Object.fromEntries(Object.entries(g).filter(([key]) => Object.hasOwn(EXPORTED, key))) as unknown as Omit<Garden, 'notify'>;
}

/** A restored garden without notification settings of its own keeps the ones in use now. */
export const keepNotify = (restored: Garden, current: Garden): Garden => (restored.notify ? restored : { ...restored, notify: current.notify });

/**
 * The full backup as a list of strings to join (or hand to a Blob), so the whole file never has to be
 * built as one string. `loadPhoto` gives a photo's base64, or null when the server doesn't have it.
 */
export async function buildFullBackup(
  garden: Garden,
  loadPhoto: (id: string) => Promise<string | null>,
  onProgress?: (n: number, of: number) => void,
): Promise<{ parts: string[]; photos: number; missing: string[] }> {
  const ids = referencedPhotoIds(garden);
  const head = JSON.stringify({ format: FULL_BACKUP_FORMAT, version: 1, createdAt: new Date().toISOString(), garden: exportableGarden(garden) });
  const parts = [`${head.slice(0, -1)},"photos":{`];
  const missing: string[] = [];
  let size = parts[0].length;
  let photos = 0;
  for (const [i, id] of ids.entries()) {
    onProgress?.(i + 1, ids.length);
    const data = isPhotoId(id) ? await loadPhoto(id) : null;
    if (!isJpegBase64(data)) {
      missing.push(id);
      continue;
    }
    const part = `${photos++ ? ',' : ''}"${id}":"${data}"`;
    size += part.length;
    if (size > MAX_BACKUP_FILE_BYTES) throw new Error(`The garden and its sky photos come to more than ${mb(MAX_BACKUP_FILE_BYTES)}, too much for one file. Delete some sky photos, or copy the server’s data folder instead.`);
    parts.push(part);
  }
  parts.push('}}');
  return { parts, photos, missing };
}

export interface ParsedBackup {
  /** A full backup (with photos), not a garden-only file. */
  full: boolean;
  garden: Garden;
  /** `[id, base64]` for each photo the garden refers to and the file holds. */
  photos: [string, string][];
  /** Photos the garden refers to that aren't in the file. */
  missing: string[];
}

const mb = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;
const bytesOf = (s: string) => new TextEncoder().encode(s).length;
/** How big the upload of one photo is (`{"dataUrl":"data:image/jpeg;base64,…"}`). */
const uploadBytes = (data: string) => data.length + '{"dataUrl":"data:image/jpeg;base64,"}'.length;

function tooLarge(what: string, bytes: number) {
  return new Error(`${what} is ${mb(bytes)}, over the server’s ${mb(MAX_REQUEST_BYTES)} request limit. Nothing was restored.`);
}

/**
 * Read either kind of backup file and check all of it, throwing a message fit to show. Nothing should
 * be uploaded or replaced before this has passed.
 */
export function parseBackup(text: string): ParsedBackup {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t valid JSON — it may be damaged or cut off.');
  }
  const full = data?.format === FULL_BACKUP_FORMAT;
  if (full && data.version !== 1) throw new Error('This backup was made by a newer version of Jardin. Update Jardin, then restore it.');
  const garden = (full ? data.garden : data) as Garden;
  const problem = gardenProblem(garden);
  if (problem) throw new Error(`${problem}. Nothing was restored.`);

  const list: unknown = garden.site.skyPhotos ?? [];
  if (!Array.isArray(list) || !list.every((p) => isPhotoId(p?.id))) throw new Error('This file has a sky photo with a bad id. Nothing was restored.');
  const gardenBytes = bytesOf(JSON.stringify(garden));
  if (gardenBytes > MAX_REQUEST_BYTES) throw tooLarge('The garden in this file', gardenBytes);

  const inFile = new Map<string, string>();
  if (full) {
    if (!data.photos || typeof data.photos !== 'object' || Array.isArray(data.photos)) throw new Error('This full backup has no photo list. Nothing was restored.');
    for (const [id, photo] of Object.entries(data.photos)) {
      if (!isPhotoId(id)) throw new Error('This file has a sky photo with a bad id. Nothing was restored.');
      if (!isJpegBase64(photo)) throw new Error(`Sky photo ${id} in this file isn’t a JPEG image. Nothing was restored.`);
      if (uploadBytes(photo) > MAX_REQUEST_BYTES) throw tooLarge(`Sky photo ${id}`, uploadBytes(photo));
      inFile.set(id, photo);
    }
  }
  const ids = referencedPhotoIds(garden);
  return {
    full,
    garden,
    photos: ids.flatMap((id): [string, string][] => (inFile.has(id) ? [[id, inFile.get(id)!]] : [])),
    missing: ids.filter((id) => !inFile.has(id)),
  };
}

/** Upload a backup's photos one at a time. Run before the garden is replaced: a failure leaves it alone. */
export async function uploadPhotos(
  photos: [string, string][],
  put: (id: string, dataUrl: string) => Promise<unknown>,
  onProgress?: (n: number, of: number) => void,
) {
  for (const [i, [id, data]] of photos.entries()) {
    onProgress?.(i + 1, photos.length);
    try {
      await put(id, `data:image/jpeg;base64,${data}`);
    } catch (e) {
      throw new Error(`Couldn’t upload sky photo ${i + 1} of ${photos.length}: ${(e as Error).message}. The garden wasn’t changed.`);
    }
  }
}
