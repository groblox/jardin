// Jardin server: JSON API + static UI. Zero runtime dependencies (node:http).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import type { Garden } from '../src/core/types.ts';
import { gardenProblem, migrateGarden, sampleGarden } from '../src/core/defaults.ts';
import { DATA_DIR, readJson, writeJson, snapshotGarden, listBackups, readBackup, backupPhotoIds } from './store.ts';
import { savePhoto, readPhoto, trashPhoto, untrashPhotos, purgeTrash } from './photos.ts';
import { loadHaConfig, saveHaConfig, haStatus, getStates, history, readSensor, entityLite } from './ha.ts';
import { getForecast, getArchive, getSeasonWeather } from './weather.ts';
import { initAgenda, notifyStatus, sendDigestNow, computeAgenda } from './agenda.ts';
import { initIrrigation, irrigationState, startRun, stopRun, logManual, evaluate } from './irrigation.ts';
import { geocode, getCanopy, getOsm } from './survey.ts';
import { loadPushover, pushoverStatus, savePushover } from './pushover.ts';
import { getLidar, lidarDatasets } from './lidar.ts';
import { askClaude, claudeStatus } from './claude.ts';
import { ADVICE_SCHEMA, buildPrompt, parseAdvice, sanitizeAdviceRequest } from '../src/core/advice.ts';
import { MAX_REQUEST_BYTES, isJpegBase64, referencedPhotoIds } from '../src/core/fullbackup.ts';

import { APP_VERSION, SERVER_FEATURES } from '../src/core/serverFeatures.ts';
import { acquireLock, releaseLock, LockHeldError } from './lock.ts';
import { HOST, TOKEN, exposureWarning, isAuthorized, loginAllowed, loopbackOnly, noteLoginFailure, sessionCookie, tokenMatches } from './access.ts';

const PORT = Number(process.env.PORT ?? 8787);
const STARTED_AT = new Date().toISOString();
const DIST = join(process.cwd(), 'dist');

// One server per data folder (two would overwrite each other and could both drive the valves).
try {
  await acquireLock(DATA_DIR, PORT);
} catch (e: any) {
  console.error(e instanceof LockHeldError ? e.message : `Couldn't start: ${e?.message ?? e}`);
  process.exit(1);
}
process.on('exit', releaseLock);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => process.exit(0));

let garden: Garden = migrateGarden(await readJson<Garden>('garden.json', sampleGarden(), { critical: true }));
// Saves must name the version they're based on, so every garden needs one (very old files have none).
if (!garden.updatedAt) garden = { ...garden, updatedAt: '1970-01-01T00:00:00.000Z' };
await loadHaConfig();
await loadPushover();
await initIrrigation(() => garden);
await initAgenda(() => garden);

type Handler = (req: IncomingMessage, url: URL, params: string[]) => Promise<unknown>;
const routes: [string, RegExp, Handler][] = [];
const route = (method: string, path: string, h: Handler) =>
  routes.push([method, new RegExp('^' + path.replace(/:[a-z]+/gi, '([^/]+)') + '$'), h]);

async function body(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    // An oversized body is still read (and dropped): leaving the loop early closes the connection, and
    // the sender can see it break instead of this message. Far beyond the limit, just hang up.
    if (size <= MAX_REQUEST_BYTES) chunks.push(c);
    else if (size > 4 * MAX_REQUEST_BYTES) break;
  }
  if (size > MAX_REQUEST_BYTES) throw Object.assign(new Error(`Too large: the server accepts at most ${MAX_REQUEST_BYTES / 1_000_000} MB per request`), { status: 413 });
  if (!chunks.length) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    // Every route reads fields off the body: `null` or a bare number counts as an empty one.
    return value && typeof value === 'object' ? value : {};
  } catch {
    throw Object.assign(new Error('Request body is not valid JSON'), { status: 400 });
  }
}

// Safety nets for the one file that matters: a snapshot before the first save of each day, and
// before any save that drops beds, obstacles, the lot outline, or many plantings / journal entries
// (a bad import, a reset, a slip on the Site map…). Restore from Settings → Your data → Backups.
const sizeOf = (g: Garden) => ({
  beds: g.beds.length,
  plantings: g.beds.reduce((s, b) => s + (b.plantings?.length ?? 0), 0),
  journal: g.journal?.length ?? 0,
  obstacles: g.site?.obstacles?.length ?? 0,
  boundary: g.site?.boundary?.length ? 1 : 0,
});
let lastDailyBackup = (await listBackups()).find((b) => b.reason === 'daily')?.at.slice(0, 10) ?? '';
let lastBigBackup = 0;
async function backupBeforeSave(next: Garden) {
  const a = sizeOf(garden);
  const b = sizeOf(next);
  // At most one "big change" snapshot per 5 minutes, so deleting things one by one doesn't push the
  // daily snapshots out of the 20 that are kept (the first one already has everything from before).
  const big = (b.beds < a.beds || b.obstacles < a.obstacles || b.boundary < a.boundary || b.plantings < a.plantings - 10 || b.journal < a.journal - 5) && Date.now() - lastBigBackup > 5 * 60000;
  const day = new Date().toISOString().slice(0, 10);
  if (!big && lastDailyBackup === day) return;
  // null = nothing on disk yet (fresh install): try again on the next save.
  const made = await snapshotGarden(big ? 'big-change' : 'daily');
  if (made && big) lastBigBackup = Date.now();
  else if (made) lastDailyBackup = day;
}

const num = (u: URL, k: string) => {
  const raw = u.searchParams.get(k);
  const v = raw == null || raw.trim() === '' ? NaN : Number(raw);
  if (!Number.isFinite(v)) throw Object.assign(new Error(`Missing or bad ${k}`), { status: 400 });
  return v;
};

route('GET', '/api/health', async () => ({ ok: true, version: APP_VERSION, startedAt: STARTED_AT, features: Object.keys(SERVER_FEATURES), authRequired: TOKEN !== '' }));
route('GET', '/api/garden', async () => garden);
route('GET', '/api/garden/version', async () => ({ updatedAt: garden.updatedAt }));
route('PUT', '/api/garden', async (req) => {
  const g = await body(req);
  const problem = gardenProblem(g);
  if (problem) throw Object.assign(new Error(`Invalid garden: ${problem}`), { status: 400 });
  // Optimistic concurrency: a client says which version it edited (X-Jardin-Base). If another device
  // saved since, refuse rather than silently overwrite; the client asks the user what to do.
  // A save that names no version (an old tab, a script) is refused too, unless it says in so many
  // words that it means to overwrite (X-Jardin-Overwrite: the other version is backed up first).
  const base = req.headers['x-jardin-base'];
  const named = typeof base === 'string' && base !== '';
  if (!named && !req.headers['x-jardin-overwrite'])
    throw Object.assign(new Error('Saving needs the version it is based on (X-Jardin-Base), or X-Jardin-Overwrite to replace the garden outright'), { status: 428, extra: { needsBase: true, updatedAt: garden.updatedAt } });
  if (named && base !== garden.updatedAt)
    throw Object.assign(new Error('The garden was changed on another device'), { status: 409, extra: { conflict: true, updatedAt: garden.updatedAt } });
  const next = { ...migrateGarden(g), updatedAt: new Date().toISOString() };
  // "Keep mine" after a conflict: the other device's version is about to go — always keep a copy.
  if (req.headers['x-jardin-overwrite']) await snapshotGarden('overwrite').catch((e) => console.error('Backup failed:', e.message));
  else await backupBeforeSave(next).catch((e) => console.error('Backup failed:', e.message));
  // Photos this save brings back (undo, a restored backup) come out of the trash.
  const had = new Set(referencedPhotoIds(garden));
  await untrashPhotos(referencedPhotoIds(next).filter((id) => !had.has(id))).catch((e) => console.error('Restoring a photo failed:', e.message));
  garden = next;
  await writeJson('garden.json', garden);
  return { ok: true, updatedAt: garden.updatedAt };
});
route('GET', '/api/backups', async () => listBackups());
route('GET', '/api/backups/:name', async (_r, _u, [name]) => readBackup(name));

route('GET', '/api/weather', async (_r, u) => getForecast(num(u, 'lat'), num(u, 'lon')));
route('GET', '/api/season-weather', async (_r, u) => getSeasonWeather(num(u, 'lat'), num(u, 'lon')));
route('GET', '/api/agenda', async () => computeAgenda());
route('GET', '/api/notify/status', async () => notifyStatus());
route('POST', '/api/notify/test', async () => sendDigestNow());
// Auto-fill's judgement calls (how many of each crop, what else to plant) go to Claude through the
// `claude` program the gardener is signed in to. The page sends garden facts only (see AdviceRequest);
// whatever comes back is reduced to catalogue crops and sane numbers before the page sees it.
route('GET', '/api/claude/status', async (_r, u) => claudeStatus(u.searchParams.get('refresh') === '1'));
route('POST', '/api/plan/advise', async (req) => {
  const request = sanitizeAdviceRequest((await body(req))?.request);
  const st = await claudeStatus();
  if (!st.available) throw Object.assign(new Error(st.message), { status: 503, extra: { code: st.reason ?? 'unavailable' } });
  const { system, user } = buildPrompt(request);
  return { advice: parseAdvice(await askClaude(system, user, ADVICE_SCHEMA), request) };
});
route('GET', '/api/pushover', async () => pushoverStatus());
route('PUT', '/api/pushover', async (req) => savePushover(await body(req)));
route('GET', '/api/archive', async (_r, u) => {
  const start = u.searchParams.get('start') ?? '';
  const end = u.searchParams.get('end') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw Object.assign(new Error('Bad dates'), { status: 400 });
  return getArchive(num(u, 'lat'), num(u, 'lon'), start, end);
});

route('GET', '/api/survey/canopy', async (_r, u) => getCanopy(num(u, 'lat'), num(u, 'lon'), num(u, 'radius')));
route('GET', '/api/geocode', async (_r, u) => geocode(u.searchParams.get('q') ?? ''));
route('GET', '/api/survey/lidar/datasets', async (_r, u) => lidarDatasets(num(u, 'lat'), num(u, 'lon')));
route('GET', '/api/survey/lidar', async (_r, u) => getLidar(num(u, 'lat'), num(u, 'lon'), num(u, 'radius'), u.searchParams.get('dataset') ?? undefined));
route('GET', '/api/survey/osm', async (_r, u) => getOsm(num(u, 'lat'), num(u, 'lon'), num(u, 'radius')));

route('GET', '/api/ha/status', async () => haStatus());
route('PUT', '/api/ha/config', async (req) => {
  const b = await body(req);
  await saveHaConfig({ url: b.url, token: b.token });
  return haStatus();
});
route('GET', '/api/ha/entities', async () =>
  (await getStates())
    .filter((e) => /^(sensor|switch|valve|input_boolean|binary_sensor)\./.test(e.entity_id))
    .map(entityLite),
);
route('GET', '/api/ha/history', async (_r, u) => history(u.searchParams.get('entity') ?? '', Math.min(24 * 30, num(u, 'hours'))));
// The raw value with its timestamps: the page applies the same staleness rule as the server.
route('GET', '/api/ha/value', async (_r, u) => (await readSensor(u.searchParams.get('entity') ?? undefined)) ?? { value: null });

// Sky photos: see photos.ts. (They are read by the GET handler further down, which sends the JPEG itself.)
async function purgeDeletedPhotos() {
  const keep = await backupPhotoIds();
  if (!keep) return;
  for (const id of referencedPhotoIds(garden)) keep.add(id);
  await purgeTrash(keep);
}
const purgeQuietly = () => purgeDeletedPhotos().catch((e) => console.error('Emptying the photo trash failed:', e.message));
void purgeQuietly();

route('PUT', '/api/photos/:id', async (req, _u, [id]) => {
  const { dataUrl } = await body(req);
  const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(dataUrl ?? ''));
  if (!m || !isJpegBase64(m[1])) throw Object.assign(new Error('Expected a JPEG data URL'), { status: 400 });
  await savePhoto(id, Buffer.from(m[1], 'base64'));
  return { ok: true };
});
route('DELETE', '/api/photos/:id', async (_r, _u, [id]) => {
  await trashPhoto(id);
  await purgeQuietly();
  return { ok: true };
});

route('GET', '/api/irrigation', async () => irrigationState());
route('GET', '/api/irrigation/:bed/evaluate', async (_r, _u, [id]) => {
  const bed = garden.beds.find((b) => b.id === id);
  if (!bed) throw Object.assign(new Error('Unknown bed'), { status: 404 });
  const ev = await evaluate(bed);
  return { rec: ev.rec, reading: ev.reading, sensorFraction: ev.sensorFraction, taw: ev.sim.taw, raw: ev.sim.raw };
});
route('POST', '/api/irrigation/:bed/run', async (req, _u, [id]) => startRun(id, Number((await body(req)).minutes)));
route('POST', '/api/irrigation/:bed/stop', async (_r, _u, [id]) => (await stopRun(id), irrigationState()));
route('POST', '/api/irrigation/:bed/log', async (req, _u, [id]) => {
  const b = await body(req);
  await logManual(id, Number(b.minutes), b.note);
  return irrigationState();
});

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

async function serveStatic(pathname: string, res: ServerResponse) {
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, safe);
  try {
    if (!(await stat(file)).isFile()) throw 0;
  } catch {
    file = join(DIST, 'index.html');
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('UI not built — run `npm run build`, or use `npm run dev` for development.');
  }
}

// A request must never take the server down: it also runs the valve shut-off timers. (An async
// handler that throws is an unhandled rejection, which ends the Node process.)
process.on('unhandledRejection', (e) => console.error('Unhandled rejection:', e));

const decodeParam = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    throw Object.assign(new Error('Bad request path'), { status: 400 });
  }
};

createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(`${req.method} ${req.url}:`, e?.message ?? e);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Server error' }));
  });
})
  .on('error', (e: NodeJS.ErrnoException) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use by another program (HOST=${HOST}). Set PORT to a free one.` : `Server error: ${e.message}`);
    process.exit(1);
  })
  .listen(PORT, HOST, () => {
    console.log(`Jardin listening on http://${loopbackOnly ? 'localhost' : HOST}:${PORT}${TOKEN ? ' (access token required)' : ''}`);
    const warning = exposureWarning();
    if (warning) console.warn(warning);
  });

function sendJson(res: ServerResponse, status: number, data: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(data));
}

/** POST /api/login { token } → session cookie. Without a token configured there is nothing to sign in to. */
async function login(req: IncomingMessage, res: ServerResponse) {
  if (!TOKEN) return sendJson(res, 200, { ok: true });
  if (!loginAllowed()) return sendJson(res, 429, { error: 'Too many wrong tries. Wait a minute and try again.' });
  const { token } = await body(req);
  if (!tokenMatches(token)) {
    noteLoginFailure();
    return sendJson(res, 401, { error: 'That isn’t the right token.', auth: true });
  }
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie() });
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  // Home Assistant ingress serves us under a path prefix; strip anything before /api/.
  let url: URL;
  try {
    // "//" and the like are not valid request targets for `new URL` (it throws).
    url = new URL((req.url ?? '/').replace(/^\/{2,}/, '/'), 'http://localhost');
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Bad request' }));
    return;
  }
  const apiIdx = url.pathname.indexOf('/api/');
  const path = apiIdx >= 0 ? url.pathname.slice(apiIdx) : url.pathname;
  if (!path.startsWith('/api/')) return serveStatic(path, res);
  if (path !== '/api/health') {
    // Host-header (DNS-rebinding) check removed on purpose: access is open, reached over Tailscale.
    // The optional JARDIN_TOKEN sign-in below still works if the variable is ever set.
    if (path === '/api/login' && req.method === 'POST') return login(req, res);
    if (!isAuthorized(req)) return sendJson(res, 401, { error: 'Sign in required', auth: true });
  }
  const photo = req.method === 'GET' && /^\/api\/photos\/([^/]+)\.jpg$/.exec(path);
  if (photo) {
    try {
      const data = await readPhoto(decodeParam(photo[1]));
      if (!data) return sendJson(res, 404, { error: 'No such photo' });
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
      res.end(data);
    } catch (e: any) {
      // A bad id can't name a photo; anything else is a file we have but can't read right now.
      if (e?.status === 400) return sendJson(res, 404, { error: 'No such photo' });
      console.error(`GET ${path}:`, e?.message ?? e);
      sendJson(res, 500, { error: 'Couldn’t read the photo' });
    }
    return;
  }
  for (const [method, re, h] of routes) {
    const m = path.match(re);
    if (!m || method !== req.method) continue;
    try {
      const out = await h(req, url, m.slice(1).map(decodeParam));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    } catch (e: any) {
      res.writeHead(e.status ?? 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message ?? String(e), ...(e.extra ?? {}) }));
    }
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
}
