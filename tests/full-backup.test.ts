// Full backups (garden + sky photos) and the photo trash, against real servers on throw-away
// DATA_DIRs, using the page's own API client and backup code: one server is exported from, a second
// (a "new install") is restored into.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Garden, SkyPhoto } from '../src/core/model/types.ts';
import { migrateGarden } from '../src/core/gardenfile/migrate.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { MAX_REQUEST_BYTES, buildFullBackup, exportableGarden, keepNotify, parseBackup, uploadPhotos } from '../src/core/gardenfile/fullbackup.ts';
import { api } from '../src/ui/api.ts';

// Stand-ins for credentials and private addresses: none of these may appear in a backup file.
const SECRETS = {
  haUrl: 'http://127.0.0.1:9/SENTINEL-ha-address',
  haToken: 'SENTINEL-ha-token',
  pushToken: 'SENTINEL-pushover-token',
  pushUser: 'SENTINEL-pushover-user',
  appUrl: 'http://SENTINEL-phone-address.invalid',
  service: 'notify.SENTINEL_phone',
};

interface Server {
  dir: string;
  url: string;
  proc: ChildProcess;
}
const servers: Server[] = [];

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });

async function start(extraEnv: Record<string, string> = {}): Promise<Server> {
  const dir = mkdtempSync(join(tmpdir(), 'jardin-backup-'));
  const port = await freePort();
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dir, PORT: String(port) };
  for (const k of ['HA_URL', 'HA_TOKEN', 'SUPERVISOR_TOKEN', 'PUSHOVER_TOKEN', 'PUSHOVER_USER', 'HOST', 'JARDIN_TOKEN']) delete env[k];
  const proc = spawn(process.execPath, ['server/index.ts'], { env: { ...env, ...extraEnv }, stdio: 'ignore' });
  const server = { dir, url: `http://127.0.0.1:${port}/`, proc };
  servers.push(server);
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(server.url + 'api/health')).ok) return server;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

/** Point the page's API client at a server. */
const use = (s: Server) => vi.stubGlobal('document', { baseURI: s.url });

/** The smallest thing that passes for a JPEG, told apart by `n`. */
const jpeg = (n: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, n, n + 1, n + 2, 0xff, 0xd9]);
const dataUrl = (b: Buffer) => `data:image/jpeg;base64,${b.toString('base64')}`;
const sky = (id: string): SkyPhoto => ({ id, name: id, headingDeg: 0, headingSource: 'manual', width: 4096, height: 2048 });
const withPhotos = (g: Garden, ...ids: string[]): Garden => ({ ...g, site: { ...g.site, skyPhotos: ids.map(sky) } });

/** Save on the server the client points at, as the page does. */
async function save(g: Garden, opts: { overwrite?: boolean } = {}) {
  const { updatedAt } = await api.gardenVersion();
  await api.saveGarden(true, g, { base: updatedAt, ...opts });
}
const current = async () => (await api.loadGarden(true))!;
const served = async (s: Server, id: string) => {
  const r = await fetch(`${s.url}api/photos/${id}.jpg`);
  return r.ok ? Buffer.from(await r.arrayBuffer()) : r.status;
};
const inPhotos = (s: Server, id: string) => existsSync(join(s.dir, 'photos', `${id}.jpg`));
const trashFile = (s: Server, id: string) => join(s.dir, 'photos', 'trash', `${id}.jpg`);

let source: Server;
let target: Server;

beforeAll(async () => {
  source = await start({ HA_URL: SECRETS.haUrl, HA_TOKEN: SECRETS.haToken, PUSHOVER_TOKEN: SECRETS.pushToken, PUSHOVER_USER: SECRETS.pushUser });
  target = await start();
}, 30000);

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const s of servers) {
    const gone = s.proc.exitCode != null ? null : new Promise((r) => s.proc.once('exit', r));
    s.proc.kill();
    await gone;
    rmSync(s.dir, { recursive: true, force: true });
  }
});

describe('full backup: export and restore', () => {
  let file = '';

  it('puts the garden and every referenced photo in one file', async () => {
    use(source);
    await api.putPhoto('sky_one1', dataUrl(jpeg(1)));
    await api.putPhoto('sky_two2', dataUrl(jpeg(2)));
    await api.putPhoto('sky_unused', dataUrl(jpeg(3)));
    const g = await current();
    await save({ ...withPhotos(g, 'sky_one1', 'sky_two2', 'sky_gone'), notify: { ...g.notify, appUrl: SECRETS.appUrl, service: SECRETS.service } });

    const built = await buildFullBackup(await current(), api.photoBase64);
    expect(built.photos).toBe(2);
    expect(built.missing).toEqual(['sky_gone']);
    file = built.parts.join('');
    const data = JSON.parse(file);
    expect(data.format).toBe('jardin-full-backup');
    expect(Object.keys(data.photos)).toEqual(['sky_one1', 'sky_two2']);
    expect(Buffer.from(data.photos.sky_two2, 'base64')).toEqual(jpeg(2));
  });

  it('never carries Home Assistant or notification settings', async () => {
    use(source);
    expect((await current()).notify.appUrl).toBe(SECRETS.appUrl); // it is in the stored garden…
    for (const secret of Object.values(SECRETS)) expect(file).not.toContain(secret);
    expect(file).not.toContain('SENTINEL');
    expect(JSON.parse(file).garden.notify).toBeUndefined();
    // …and a stray field that found its way into a stored garden is left behind too.
    const stray = { ...(await current()), secrets: { token: SECRETS.haToken } } as Garden;
    expect(JSON.stringify(exportableGarden(stray))).not.toContain('SENTINEL');
    expect(exportableGarden(stray).beds).toEqual(stray.beds);
  });

  it('restores into a new install: photos first, then the garden', async () => {
    use(target);
    const before = await current();
    await save({ ...before, notify: { ...before.notify, digestHour: 19 } });
    const backup = parseBackup(file);
    expect(backup.full).toBe(true);
    expect(backup.missing).toEqual(['sky_gone']);
    const progress: string[] = [];
    await uploadPhotos(backup.photos, api.putPhoto, (n, of) => progress.push(`${n}/${of}`));
    expect(progress).toEqual(['1/2', '2/2']);
    await save(migrateGarden(keepNotify(backup.garden, await current())));

    const after = await current();
    expect(after.beds).toEqual(JSON.parse(file).garden.beds);
    expect(after.site.skyPhotos!.map((p) => p.id)).toEqual(['sky_one1', 'sky_two2', 'sky_gone']);
    expect(after.notify.digestHour).toBe(19); // this install's own settings stay
    expect(await served(target, 'sky_one1')).toEqual(jpeg(1));
    expect(await served(target, 'sky_two2')).toEqual(jpeg(2));
    expect(await served(target, 'sky_unused')).toBe(404); // not referenced, so not in the file
  });

  it('still restores a plain garden file, as older versions downloaded', async () => {
    use(target);
    const old = { ...sampleGarden(), household: 5 };
    old.notify = { ...old.notify, digestHour: 4 };
    const backup = parseBackup(JSON.stringify(old, null, 2));
    expect(backup).toMatchObject({ full: false, photos: [], missing: [] });
    await uploadPhotos(backup.photos, api.putPhoto);
    await save(migrateGarden(keepNotify(backup.garden, await current())));
    expect(await current()).toMatchObject({ household: 5, notify: { digestHour: 4 } });
  });
});

describe('deleted photos', () => {
  it('go to the trash, are still served, and come back on undo', async () => {
    use(target);
    await api.putPhoto('sky_undo', dataUrl(jpeg(10)));
    const withIt = withPhotos(await current(), 'sky_undo');
    await save(withIt);

    await api.deletePhoto('sky_undo');
    await save(withPhotos(withIt));
    expect(inPhotos(target, 'sky_undo')).toBe(false);
    expect(readFileSync(trashFile(target, 'sky_undo'))).toEqual(jpeg(10));
    expect(await served(target, 'sky_undo')).toEqual(jpeg(10));

    await save(withIt); // undo
    expect(inPhotos(target, 'sky_undo')).toBe(true);
    expect(existsSync(trashFile(target, 'sky_undo'))).toBe(false);
  });

  it('come back when an older server backup is restored', async () => {
    use(target);
    await api.putPhoto('sky_backup', dataUrl(jpeg(11)));
    await save(withPhotos(await current(), 'sky_backup'));
    await api.deletePhoto('sky_backup');
    await save(withPhotos(await current()), { overwrite: true }); // snapshots the version with the photo
    expect(inPhotos(target, 'sky_backup')).toBe(false);

    const names = (await api.backups()).map((b) => b.name);
    const older = (await Promise.all(names.map((n) => api.backup(n)))).find((g) => g.site.skyPhotos?.some((p) => p.id === 'sky_backup'))!;
    await save(migrateGarden(older));
    expect(inPhotos(target, 'sky_backup')).toBe(true);
    expect(await served(target, 'sky_backup')).toEqual(jpeg(11));
  });

  it('are removed only when past the retention window and no backup refers to them', async () => {
    use(target);
    for (const [i, id] of ['sky_kept', 'sky_old', 'sky_fresh'].entries()) await api.putPhoto(id, dataUrl(jpeg(20 + i)));
    await save(withPhotos(await current(), 'sky_kept'));
    await save(withPhotos(await current()), { overwrite: true }); // a backup now refers to sky_kept
    for (const id of ['sky_kept', 'sky_old', 'sky_fresh']) await api.deletePhoto(id);
    const longAgo = new Date(Date.now() - 40 * 86_400_000);
    for (const id of ['sky_kept', 'sky_old']) utimesSync(trashFile(target, id), longAgo, longAgo);

    // While any backup can't be read, nothing is thrown away.
    const damaged = join(target.dir, 'backups', 'garden-2000-01-01-00-00-daily.json');
    writeFileSync(damaged, '{"site":');
    await api.deletePhoto('sky_nothing');
    expect(existsSync(trashFile(target, 'sky_old'))).toBe(true);

    unlinkSync(damaged);
    await api.deletePhoto('sky_nothing');
    expect(existsSync(trashFile(target, 'sky_old'))).toBe(false);
    expect(await served(target, 'sky_old')).toBe(404);
    expect(await served(target, 'sky_kept')).toEqual(jpeg(20));
    expect(await served(target, 'sky_fresh')).toEqual(jpeg(22));
  });
});

describe('what restore refuses', () => {
  const bundle = (photos: Record<string, unknown>, ids: string[] = []) =>
    JSON.stringify({ format: 'jardin-full-backup', version: 1, garden: withPhotos(sampleGarden(), ...ids), photos });
  const ok = jpeg(30).toString('base64');

  it('photo ids that could leave the photos folder', async () => {
    for (const id of ['../garden', '..\\garden', 'a/b/c/d', '..%2Fgarden', 'x', 'sky.jpg']) {
      expect(() => parseBackup(bundle({ [id]: ok }))).toThrow(/bad id/);
      expect(() => parseBackup(bundle({}, [id]))).toThrow(/bad id/);
      expect(() => parseBackup(JSON.stringify(withPhotos(sampleGarden(), id)))).toThrow(/bad id/);
    }
    use(target);
    const before = readFileSync(join(target.dir, 'garden.json'), 'utf8');
    await expect(api.putPhoto('../garden', dataUrl(jpeg(30)))).rejects.toMatchObject({ status: 400 });
    await expect(api.deletePhoto('../garden')).rejects.toMatchObject({ status: 400 });
    expect((await fetch(`${target.url}api/photos/..%2Fgarden.jpg`)).status).toBe(404);
    expect(readFileSync(join(target.dir, 'garden.json'), 'utf8')).toBe(before);
    expect(readdirSync(target.dir).filter((f) => f.endsWith('.jpg'))).toEqual([]);
  });

  it('photo data that is not a JPEG', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
    use(target);
    for (const bad of [png, '/9j/!!!!', `${ok}=x`, '', 42]) {
      expect(() => parseBackup(bundle({ sky_bad1: bad }, ['sky_bad1']))).toThrow(/isn’t a JPEG/);
      await expect(api.putPhoto('sky_bad1', `data:image/jpeg;base64,${bad}`)).rejects.toMatchObject({ status: 400 });
    }
    expect(inPhotos(target, 'sky_bad1')).toBe(false);
  });

  it('files that are not a backup, or are from a newer version', () => {
    expect(() => parseBackup('{"format":')).toThrow(/valid JSON/);
    expect(() => parseBackup('null')).toThrow(/Not a Jardin garden file/);
    expect(() => parseBackup('{"hello":1}')).toThrow(/Not a Jardin garden file/);
    expect(() => parseBackup(JSON.stringify({ format: 'jardin-full-backup', version: 2 }))).toThrow(/newer version/);
    expect(() => parseBackup(JSON.stringify({ format: 'jardin-full-backup', version: 1, garden: sampleGarden() }))).toThrow(/no photo list/);
  });

  it('anything over the request size limit, saying so', async () => {
    const huge = `/9j/${'A'.repeat(MAX_REQUEST_BYTES)}`;
    expect(() => parseBackup(bundle({ sky_huge: huge }, ['sky_huge']))).toThrow(/25 MB request limit.*Nothing was restored/);
    const garden = sampleGarden();
    garden.site.underlay = { dataUrl: huge, x: 0, y: 0, widthFt: 10, opacity: 1 };
    expect(() => parseBackup(JSON.stringify(garden))).toThrow(/25 MB request limit/);

    // The server answers with the reason (rather than just dropping the connection), and stores nothing.
    use(target);
    await expect(api.putPhoto('sky_huge', `data:image/jpeg;base64,${huge}`)).rejects.toMatchObject({ status: 413, message: expect.stringContaining('at most 25 MB') });
    await expect(uploadPhotos([['sky_huge', huge]], api.putPhoto)).rejects.toThrow(/at most 25 MB.*The garden wasn’t changed/);
    expect(inPhotos(target, 'sky_huge')).toBe(false);
    expect((await api.health()).ok).toBe(true);
  });
});
