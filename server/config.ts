// Everything the server reads from the environment, read once.
import { join } from 'node:path';

export interface Config {
  host: string;
  port: number;
  /** JARDIN_TOKEN: when set, every request but the health check must prove it knows it. */
  token: string;
  dataDir: string;
  /** The built page. */
  distDir: string;
  homeAssistant: {
    /** Injected when running as a Home Assistant add-on. */
    supervisorToken: string;
    url?: string;
    token?: string;
  };
  pushover: { token?: string; user?: string };
  /** Where a phone can reach Jardin, for links in notifications (Settings wins). */
  appUrl?: string;
  claude: { bin: string; model: string; timeoutMs: number; useApiKey: boolean };
  maps: { canopyBase: string; overpassUrls: string[]; nominatimUrl: string; lidarIndexUrl: string };
}

export function readConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): Config {
  return {
    host: env.HOST?.trim() || '127.0.0.1',
    port: Number(env.PORT ?? 8787),
    token: env.JARDIN_TOKEN?.trim() || '',
    dataDir: env.DATA_DIR ?? join(cwd, 'data'),
    distDir: join(cwd, 'dist'),
    homeAssistant: { supervisorToken: env.SUPERVISOR_TOKEN ?? '', url: env.HA_URL, token: env.HA_TOKEN },
    pushover: { token: env.PUSHOVER_TOKEN, user: env.PUSHOVER_USER },
    appUrl: env.JARDIN_URL,
    claude: {
      bin: env.JARDIN_CLAUDE_BIN || 'claude',
      model: env.JARDIN_CLAUDE_MODEL || 'sonnet',
      timeoutMs: Number(env.JARDIN_CLAUDE_TIMEOUT_MS) || 180_000,
      useApiKey: !!env.JARDIN_CLAUDE_USE_API_KEY,
    },
    maps: {
      canopyBase: env.CANOPY_BASE ?? 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/',
      overpassUrls: (env.OVERPASS_URLS ?? 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter,https://overpass.private.coffee/api/interpreter').split(','),
      nominatimUrl: env.NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org',
      lidarIndexUrl: env.LIDAR_INDEX_URL ?? 'https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson',
    },
  };
}
