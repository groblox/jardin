// The server put together: the parts, given to each other, behind one request handler. The tests build the
// same app with a stand-in for the outside world.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { APP_VERSION, SERVER_FEATURES } from '../src/core/shared/serverFeatures.ts';
import { createNotifier } from './agenda/notifier.ts';
import { systemClock, type Clock } from './clock.ts';
import type { Config } from './config.ts';
import { createAccess } from './http/access.ts';
import { HttpError, messageOf } from './http/errors.ts';
import { Reply, Router, send } from './http/router.ts';
import { serveStatic } from './http/static.ts';
import { createCanopyMap } from './integrations/canopy.ts';
import { createClaude } from './integrations/claude.ts';
import { connectHomeAssistant } from './integrations/home-assistant/index.ts';
import { createLidar } from './integrations/lidar/index.ts';
import { createOpenStreetMap } from './integrations/openstreetmap.ts';
import { createPushover } from './integrations/pushover.ts';
import { createWeather } from './integrations/weather.ts';
import { createIrrigation } from './irrigation/irrigation.ts';
import { assistantRoutes } from './routes/assistant.ts';
import { emptyTrash, gardenRoutes } from './routes/garden.ts';
import { homeAssistantRoutes } from './routes/homeassistant.ts';
import { irrigationRoutes } from './routes/irrigation.ts';
import { surveyRoutes } from './routes/survey.ts';
import { weatherRoutes } from './routes/weather.ts';
import { createBackups } from './storage/backups.ts';
import { createJsonFiles } from './storage/files.ts';
import { openGardenStore } from './storage/garden.ts';
import { createPhotos } from './storage/photos.ts';

/** What the server needs from the outside, so a test can bring its own. */
export interface Outside {
  fetchFn: typeof fetch;
  clock: Clock;
}

export type Services = Awaited<ReturnType<typeof createServices>>;

async function createServices(config: Config, { fetchFn, clock }: Outside) {
  const files = createJsonFiles(config.dataDir);
  const backups = createBackups(config.dataDir);
  const photos = createPhotos(config.dataDir);
  const garden = await openGardenStore({ files, backups, photos });
  const ha = await connectHomeAssistant({ config: config.homeAssistant, files, fetchFn, now: clock.now });
  const weather = createWeather({ files, fetchFn, now: clock.now });
  const pushover = await createPushover({ config: config.pushover, files, fetchFn });
  const irrigation = await createIrrigation({ garden: garden.current, ha, weather, files, clock });
  const notifier = await createNotifier({ garden: garden.current, ha, weather, irrigation, pushover, files, clock, appUrl: config.appUrl });
  return {
    clock, backups, photos, garden, ha, weather, pushover, irrigation, notifier,
    claude: createClaude(config.claude),
    canopy: createCanopyMap({ base: config.maps.canopyBase, files, fetchFn }),
    osm: createOpenStreetMap({ config: config.maps, files, fetchFn }),
    lidar: createLidar({ indexUrl: config.maps.lidarIndexUrl, files, fetchFn }),
  };
}

export type App = Awaited<ReturnType<typeof createApp>>;

export async function createApp(config: Config, outside: Partial<Outside> = {}) {
  const { fetchFn = fetch, clock = systemClock } = outside;
  const services = await createServices(config, { fetchFn, clock });
  const access = createAccess(config, clock.now);
  const startedAt = new Date(clock.now()).toISOString();

  const router = new Router();
  router.on('GET', '/api/health', () => ({ ok: true, version: APP_VERSION, startedAt, features: Object.keys(SERVER_FEATURES), authRequired: access.required }));
  router.on('POST', '/api/login', async ({ body }) => access.login((await body()).token));
  for (const add of [gardenRoutes, weatherRoutes, homeAssistantRoutes, irrigationRoutes, assistantRoutes, surveyRoutes]) add(router, services);
  const open = new Set(['/api/health', '/api/login']);

  async function answer(req: IncomingMessage): Promise<Reply> {
    let url: URL;
    try {
      // "//" and the like are not request targets `new URL` accepts.
      url = new URL((req.url ?? '/').replace(/^\/{2,}/, '/'), 'http://localhost');
    } catch {
      throw new HttpError(400, 'Bad request');
    }
    // Home Assistant ingress serves us under a path of its own; everything before /api/ is dropped.
    const at = url.pathname.indexOf('/api/');
    if (at < 0) return serveStatic(config.distDir, url.pathname);
    const path = url.pathname.slice(at);
    if (!open.has(path) && !access.allows(req)) throw new HttpError(401, 'Sign in required', { auth: true });
    const out = await router.handle(req, path, url.searchParams);
    return out instanceof Reply ? out : new Reply(200, out);
  }

  return {
    services,
    warning: access.warning(),

    /** Never throws: a request must not take the server down, which also closes the valves. */
    async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
      try {
        send(res, await answer(req));
      } catch (e) {
        const known = e instanceof HttpError;
        if (!known) console.error(`${req.method} ${req.url}:`, messageOf(e));
        send(res, new Reply(known ? e.status : 500, { error: known ? e.message : 'Something went wrong on the Jardin server. Its log says more.', ...(known ? e.extra : {}) }));
      }
    },

    /** Close what an earlier process left open, then start the schedules. */
    async start() {
      await services.irrigation.open();
      services.notifier.open();
      void emptyTrash(services);
    },

    /** Stop the schedules and close every valve. */
    async stop() {
      services.notifier.close();
      await services.irrigation.close();
    },
  };
}
