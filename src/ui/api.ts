import type { Garden, IrrigationEvent, WeatherBundle, DailyWeather } from '../core/model/types.ts';
import type { CanopyFetch, OsmFetch } from '../core/site/survey.ts';
import type { LidarPayload } from '../core/site/lidar.ts';
import { fetchForecast, fetchArchive, fetchSeasonWeather, type SeasonWeather } from '../core/weather/weather.ts';
import type { ServerHealth } from '../core/shared/serverFeatures.ts';
import type { Advice, AdviceRequest } from '../core/planning/advice.ts';
import type { EntityReading } from '../core/water/sensors.ts';
import { toBase64 } from '../core/gardenfile/fullbackup.ts';

const apiUrl = (p: string) => new URL('api/' + p, document.baseURI).toString();

/** Called when the server answers "sign in first" (it was started with JARDIN_TOKEN). */
let onAuthRequired: (() => void) | null = null;
export const setAuthHandler = (fn: (() => void) | null) => {
  onAuthRequired = fn;
};

async function j<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data?.auth && path !== 'login') onAuthRequired?.();
  if (!res.ok) throw Object.assign(new Error(data.error ?? `Request failed (${res.status})`), { status: res.status, data }) as ApiError;
  return data as T;
}

export interface ApiError extends Error {
  status?: number;
  data?: any;
}

export interface BackupInfo {
  name: string;
  at: string;
  reason: 'daily' | 'big-change' | 'overwrite' | 'repair';
  bytes: number;
}

export interface HaStatus {
  mode: 'addon' | 'manual' | 'demo';
  ok: boolean;
  error?: string;
  version?: string;
  url?: string;
}

/** Whether the server can ask Claude (through the `claude` program the gardener is signed in to). */
export interface ClaudeStatusInfo {
  available: boolean;
  reason?: 'not-installed' | 'not-signed-in' | 'error';
  method?: 'subscription' | 'api';
  plan?: string;
  model: string;
  message: string;
}

export interface PushoverStatus {
  configured: boolean;
  hasToken: boolean;
  hasUser: boolean;
}

export interface HaEntityLite {
  id: string;
  name: string;
  state: string;
  unit?: string;
  deviceClass?: string;
  /** ISO: when the device last reported / when the state last changed. */
  reportedAt?: string;
  changedAt?: string;
}

export interface ActiveRun {
  bedId: string;
  entity: string;
  start: string;
  endsAt: string;
  minutes: number;
  source: 'manual' | 'auto';
}

export interface IrrigationStatus {
  events: IrrigationEvent[];
  active: ActiveRun[];
  decisions: Record<string, { bedId: string; at: string; action: string; message: string }>;
}

const LS_KEY = 'jardin.garden.v1';

/** What answered at `api/health`: Jardin's server, nothing (a plain static build), or a server that should be there but isn't answering. */
export type Probe = 'server' | 'static' | 'down';

/**
 * Only a clean "nothing here" answer (a 404, or the static host's HTML fallback) means a static
 * build. A timeout, a refused connection or a proxy error means the server is slow, restarting or
 * down — treating that as "no server" would open the app on a browser-only sample garden.
 */
export async function probeServer(): Promise<{ probe: Probe; health: ServerHealth | null }> {
  for (const timeout of [3000, 8000]) {
    try {
      const r = await fetch(apiUrl('health'), { signal: AbortSignal.timeout(timeout) });
      if (r.ok) {
        const data = await r.json().catch(() => null);
        return data?.ok === true ? { probe: 'server', health: data as ServerHealth } : { probe: 'static', health: null };
      }
      if (r.status < 500) return { probe: 'static', health: null };
    } catch {
      /* timed out or refused: try once more, with more patience */
    }
  }
  return { probe: 'down', health: null };
}

export const api = {
  /**
   * The garden from the server, or from this browser. Throws when a garden IS stored in the browser
   * but can't be read (the caller must not quietly start a sample garden then: the next autosave
   * would replace it); returns null when there is none, or storage isn't available.
   */
  async loadGarden(server: boolean): Promise<Garden | null> {
    if (server) return j<Garden>('garden');
    let s: string | null;
    try {
      s = localStorage.getItem(LS_KEY);
    } catch {
      return null;
    }
    return s ? (JSON.parse(s) as Garden) : null;
  },
  /** The raw text of the garden kept in this browser (for "download the copy that can't be read"). */
  localGardenText(): string | null {
    try {
      return localStorage.getItem(LS_KEY);
    } catch {
      return null;
    }
  },
  /**
   * Move an unreadable browser copy aside under a dated key so a new garden can take its place.
   * Copy first, remove after: if the copy can't be written, the original is left where it was.
   */
  setAsideLocalGarden(): string | null {
    try {
      const text = localStorage.getItem(LS_KEY);
      if (text == null) return null;
      const key = `${LS_KEY}.unreadable-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      localStorage.setItem(key, text);
      if (localStorage.getItem(key) !== text) return null;
      localStorage.removeItem(LS_KEY);
      return key;
    } catch {
      return null;
    }
  },
  login: (token: string) => j<{ ok: true }>('login', { method: 'POST', body: JSON.stringify({ token }) }),
  /**
   * Save the garden. On the server, `base` is the version (updatedAt) this edit started from; the
   * server answers 409 if another device saved in between. `keepalive` lets a small save finish while
   * the page is being hidden or closed (browsers cap keepalive bodies at 64 KB). `overwrite` (after
   * "Keep mine" on a conflict) asks the server to back up the version being replaced first.
   */
  async saveGarden(server: boolean, g: Garden, opts: { base?: string | null; keepalive?: boolean; overwrite?: boolean } = {}): Promise<{ updatedAt?: string }> {
    if (server) {
      const body = JSON.stringify(g);
      const headers: Record<string, string> = {};
      if (opts.base) headers['X-Jardin-Base'] = opts.base;
      if (opts.overwrite) headers['X-Jardin-Overwrite'] = '1';
      return j<{ updatedAt: string }>('garden', {
        method: 'PUT',
        body,
        keepalive: !!opts.keepalive && body.length < 60_000,
        headers,
      });
    }
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(g));
    } catch {
      /* storage unavailable */
    }
    return {};
  },
  health: () => j<ServerHealth>('health'),
  gardenVersion: () => j<{ updatedAt: string }>('garden/version'),
  backups: () => j<BackupInfo[]>('backups'),
  backup: (name: string) => j<Garden>(`backups/${encodeURIComponent(name)}`),
  weather(server: boolean, lat: number, lon: number): Promise<WeatherBundle> {
    return server ? j(`weather?lat=${lat}&lon=${lon}`) : fetchForecast(lat, lon);
  },
  archive(server: boolean, lat: number, lon: number, start: string, end: string): Promise<DailyWeather[]> {
    return server ? j(`archive?lat=${lat}&lon=${lon}&start=${start}&end=${end}`) : fetchArchive(lat, lon, start, end);
  },
  async seasonWeather(server: boolean, lat: number, lon: number, forecast: WeatherBundle): Promise<SeasonWeather> {
    return server ? j(`season-weather?lat=${lat}&lon=${lon}`) : fetchSeasonWeather(lat, lon, forecast);
  },
  notifyStatus: () => j<{ lastDigest?: string; lastFrost?: string; lastPublish?: string; lastError?: string; mode: string; sent: { at: string; title: string; message: string; url?: string }[] }>('notify/status'),
  notifyTest: () => j<{ title: string; message: string }>('notify/test', { method: 'POST' }),
  claudeStatus: (refresh = false) => j<ClaudeStatusInfo>(`claude/status${refresh ? '?refresh=1' : ''}`),
  /** Claude's view of what to grow and how many (server mode only; the answer is already checked). */
  advise: (request: AdviceRequest) => j<{ advice: Advice }>('plan/advise', { method: 'POST', body: JSON.stringify({ request }) }).then((r) => r.advice),
  pushover: () => j<PushoverStatus>('pushover'),
  photoUrl: (id: string) => apiUrl(`photos/${encodeURIComponent(id)}.jpg`),
  /** A stored photo as base64 (for a full backup); null when the server doesn't have it. */
  async photoBase64(id: string): Promise<string | null> {
    const res = await fetch(apiUrl(`photos/${encodeURIComponent(id)}.jpg`));
    if (res.status === 404) return null;
    if (res.status === 401) onAuthRequired?.();
    if (!res.ok) throw new Error(`Couldn’t read a sky photo from the server (${res.status})`);
    return toBase64(new Uint8Array(await res.arrayBuffer()));
  },
  putPhoto: (id: string, dataUrl: string) => j<{ ok: true }>(`photos/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ dataUrl }) }),
  deletePhoto: (id: string) => j<{ ok: true }>(`photos/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  lidarDatasets: (lat: number, lon: number) => j<{ name: string; year: number | null; count: number }[]>(`survey/lidar/datasets?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`),
  lidar: (lat: number, lon: number, radiusM: number, dataset?: string) =>
    j<LidarPayload>(`survey/lidar?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&radius=${Math.round(radiusM)}${dataset ? `&dataset=${encodeURIComponent(dataset)}` : ''}`),
  pushoverSave: (cfg: { token?: string; user?: string; clear?: boolean }) => j<PushoverStatus>('pushover', { method: 'PUT', body: JSON.stringify(cfg) }),
  haStatus: () => j<HaStatus>('ha/status'),
  haConfig: (url: string, token: string) => j<HaStatus>('ha/config', { method: 'PUT', body: JSON.stringify({ url, token }) }),
  entities: () => j<HaEntityLite[]>('ha/entities'),
  history: (entity: string, hours: number) => j<{ t: number; v: number }[]>(`ha/history?entity=${encodeURIComponent(entity)}&hours=${hours}`),
  value: (entity: string) => j<EntityReading>(`ha/value?entity=${encodeURIComponent(entity)}`),
  surveyCanopy: (lat: number, lon: number, radiusM: number) => j<CanopyFetch>(`survey/canopy?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&radius=${Math.round(radiusM)}`),
  geocode: (q: string) => j<{ label: string; lat: number; lon: number }[]>(`geocode?q=${encodeURIComponent(q)}`),
  surveyOsm: (lat: number, lon: number, radiusM: number) => j<OsmFetch>(`survey/osm?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&radius=${Math.round(radiusM)}`),
  irrigation: () => j<IrrigationStatus>('irrigation'),
  run: (bedId: string, minutes: number) => j<ActiveRun>(`irrigation/${bedId}/run`, { method: 'POST', body: JSON.stringify({ minutes }) }),
  stop: (bedId: string) => j<IrrigationStatus>(`irrigation/${bedId}/stop`, { method: 'POST' }),
  log: (bedId: string, minutes: number, note?: string) => j<IrrigationStatus>(`irrigation/${bedId}/log`, { method: 'POST', body: JSON.stringify({ minutes, note }) }),
};
