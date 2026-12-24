// JSON files in the data folder. A write is all or nothing (a temporary file, flushed, then renamed over the
// old one) and writes to one file never overlap.
import { mkdir, open, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { messageOf } from '../http/errors.ts';

export type JsonFiles = ReturnType<typeof createJsonFiles>;

const codeOf = (e: unknown) => (e as NodeJS.ErrnoException | undefined)?.code;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Rename, trying again when a sync client or virus scanner has the target open for a moment (Windows). */
export async function replaceFile(from: string, to: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (e) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(codeOf(e) ?? '')) throw e;
      await pause(50 * attempt);
    }
  }
}

export function createJsonFiles(dir: string) {
  const writing = new Map<string, Promise<void>>();

  return {
    dir,

    /**
     * Read a file. A missing one gives `fallback`. One that is there but can't be read or parsed (locked by a
     * sync client, half-written, corrupt) is tried again when `critical`, and then refuses to load: starting
     * from defaults would overwrite the real data on the next save. Caches just fall back.
     */
    async read<T>(name: string, fallback: T, opts: { critical?: boolean } = {}): Promise<T> {
      const file = join(dir, name);
      const tries = opts.critical ? 5 : 1;
      for (let attempt = 1; ; attempt++) {
        try {
          return JSON.parse(await readFile(file, 'utf8')) as T;
        } catch (e) {
          if (codeOf(e) === 'ENOENT') return fallback;
          if (attempt < tries) {
            await pause(400 * attempt);
            continue;
          }
          if (opts.critical) throw new Error(`Can't read ${file} (${messageOf(e)}). Fix or move the file, then restart — Jardin won't replace it with defaults.`);
          console.error(`Ignoring unreadable ${file}: ${messageOf(e)}`);
          return fallback;
        }
      }
    },

    write(name: string, value: unknown): Promise<void> {
      const text = JSON.stringify(value, null, 2);
      const next = (writing.get(name) ?? Promise.resolve()).then(async () => {
        await mkdir(dir, { recursive: true });
        const tmp = join(dir, `.${name}.tmp`);
        const fh = await open(tmp, 'w');
        try {
          await fh.writeFile(text);
          await fh.sync();
        } finally {
          await fh.close();
        }
        await replaceFile(tmp, join(dir, name));
      });
      writing.set(name, next.catch(() => {}));
      return next;
    },
  };
}
