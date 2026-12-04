import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Garden, SetupStepId, WeatherBundle } from '../core/types.ts';
import { migrateGarden, sampleGarden } from '../core/defaults.ts';
import { heightfieldFor, periodDates, setHeightfield, sunInputsKey, type SunMap, type SunPeriod } from '../core/shade.ts';
import { decodeLidar, toHeightfield, type Heightfield, type LidarGrid } from '../core/lidar.ts';
import { photoInBed } from '../core/skyphoto.ts';
import { bedSquareCentres } from '../core/bedgeo.ts';
import { isoDate, parseIso } from '../core/util.ts';
import { api, probeServer, setAuthHandler, type ApiError, type IrrigationStatus } from './api.ts';
import { missingServerFeatures } from '../core/serverFeatures.ts';
import { freshValues, staleReadings, type EntityReading, type StaleProblem } from '../core/sensors.ts';
import { buildHash, parseHash, tabUsesBed, tabUsesSeason, type LinkTarget } from '../core/links.ts';
import { applyMarks } from '../core/agendamarks.ts';
import { agendaRiskItems, type AgendaItem } from '../core/today.ts';
import type { SeasonWeather } from '../core/weather.ts';

export type Tab = 'today' | 'site' | 'beds' | 'plan' | 'water' | 'health' | 'forecast' | 'journal' | 'settings';
const TABS: Tab[] = ['today', 'site', 'beds', 'plan', 'water', 'health', 'forecast', 'journal', 'settings'];

interface SunState {
  map: SunMap | null;
  period: SunPeriod;
  date: string;
  computing: boolean;
  progress: number;
  /** Separate, always-on growing-season map used for bed suitability. */
  season: SunMap | null;
}

/**
 * Why the garden couldn't be loaded at startup: the server isn't answering, it answered without a
 * usable garden, or the copy kept in this browser (browser-only mode) can't be read.
 */
export type BootError = 'unreachable' | 'load' | 'local';

interface Ctx {
  ready: boolean;
  /** Set when startup failed; nothing is shown or saved until a retry succeeds. */
  bootError: BootError | null;
  /** Load again. `offline` skips the server and opens the copy kept in this browser. */
  boot: (opts?: { offline?: boolean; fresh?: boolean }) => Promise<void>;
  /** The server wants a token (it was started with JARDIN_TOKEN) and this browser hasn't given one. */
  authRequired: boolean;
  /** Sign in with the token; resolves to an error message, or null when it worked. */
  login: (token: string) => Promise<string | null>;
  server: boolean;
  garden: Garden;
  update: (fn: (g: Garden) => Garden, opts?: { history?: boolean }) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /**
   * Delete something and offer to take it back: applies `fn` as its own undo step and shows
   * "<text> · Undo" for a few seconds (replaces confirm() dialogs).
   */
  removeWithUndo: (text: string, fn: (g: Garden) => Garden) => void;
  /** The "Deleted … · Undo" message currently showing, if any. */
  toast: { id: number; text: string } | null;
  undoToast: () => void;
  dismissToast: () => void;
  /** Things this page relies on that the running server doesn't have (it is older than the page); empty when fine or unknown. */
  serverMissing: string[];
  weather: WeatherBundle | null;
  weatherError: string | null;
  refreshWeather: () => void;
  seasonWeather: SeasonWeather | null;
  /**
   * The garden's date (YYYY-MM-DD in the site's own time zone, from the forecast; this computer's date
   * until the forecast has loaded). Every view uses this, so Today, Beds, Plan and the Journal agree.
   */
  todayIso: string;
  /** `todayIso` as a Date (local noon, see parseIso). */
  todayDate: Date;
  /** Active pest & disease items on Today's agenda (after Done / Snooze / Not-this-year marks). */
  agendaRisks: AgendaItem[];
  /**
   * Latest soil-moisture reading per bed id (server mode; refreshed every 30 s). The only sensor poll for beds.
   * A stale reading is null here; `staleSensors` says which beds those are and for how long.
   */
  readings: Record<string, number | null>;
  staleSensors: Record<string, StaleProblem>;
  sun: SunState;
  setSunPeriod: (p: SunPeriod, date?: string) => void;
  irrigation: IrrigationStatus | null;
  refreshIrrigation: () => Promise<void>;
  tab: Tab;
  setTab: (t: Tab) => void;
  /** Open Site & sun at a particular setup step. */
  openSiteStep: (s: SetupStepId) => void;
  /** The step openSiteStep asked for, until Site & sun has moved to it (it stays mounted between visits). */
  pendingSiteStep: SetupStepId | null;
  clearPendingSiteStep: () => void;
  selectedBedId: string | null;
  setSelectedBedId: (id: string | null) => void;
  /** The season Beds / Plan are showing, kept in the page address so a link can open on it (null = their own default). */
  urlSeason: number | null;
  setUrlSeason: (y: number | null) => void;
  /** The same value, readable at once from an effect (a hidden view's effects run again with values from before it was hidden). */
  urlSeasonRef: { readonly current: number | null };
  /** Crop id queued to be picked as the brush when BedsView opens (e.g. from a Plant now chip). */
  pendingBrush: string | null;
  setPendingBrush: (id: string | null) => void;
  openBedsWithPlant: (plantId: string, season?: number) => void;
  /** A planting queued to be selected when BedsView opens (e.g. from a row of Plan's timeline). */
  pendingPlanting: { bedId: string; plantingId: string } | null;
  setPendingPlanting: (p: { bedId: string; plantingId: string } | null) => void;
  /** Open Beds on this bed and season with the planting selected and the date on the day it goes in. */
  openBedsAtPlanting: (bedId: string, plantingId: string, season: number) => void;
  saveState: SaveState;
  /** Set when another device saved since this one loaded; autosave pauses until resolved. */
  conflict: { updatedAt: string } | null;
  resolveConflict: (keep: 'mine' | 'theirs') => Promise<void>;
  /** A short message for the top of the app ("Updated with changes saved on another device"). */
  notice: string | null;
  clearNotice: () => void;
  /** The site's LiDAR scan (when one was fetched), projected onto the map. */
  lidar: { grid: LidarGrid | null; hf: Heightfield | null; loading: boolean; error: string | null };
}

export type SaveState = 'saved' | 'saving' | 'error' | 'conflict';

const GardenCtx = createContext<Ctx | null>(null);

export function useGarden(): Ctx {
  const c = useContext(GardenCtx);
  if (!c) throw new Error('useGarden outside provider');
  return c;
}

/**
 * Keeps a view's season and the season in the page address in step, both ways: the view reports the
 * season it shows, and a season set from outside (a link, another page, "open this planting") moves it.
 *
 * Views stay mounted while hidden and run their effects again when shown. If the address changed in the
 * meantime, a plain "report mine" + "follow theirs" pair of effects fires together and the two then
 * chase each other for ever (Beds → Plan → another season → Beds crashed the Beds page). So the view
 * remembers the address value it last agreed with: it only reports while that still stands, and only
 * follows a value it has not seen. The address is read through a ref because those re-run effects may
 * still hold the value from before the view was hidden.
 */
export function useSeasonLink(season: number, follow: (year: number) => void): void {
  const { urlSeason, urlSeasonRef, setUrlSeason } = useGarden();
  const seen = useRef(urlSeasonRef.current);
  // Report (declared first: on a return it must leave an outside change for the next effect to accept).
  useEffect(() => {
    const now = urlSeasonRef.current;
    if (now != null && seen.current !== now) return; // an outside season is waiting to be followed
    seen.current = season;
    setUrlSeason(season);
  }, [season]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follow.
  useEffect(() => {
    const now = urlSeasonRef.current;
    if (now === seen.current) return;
    if (now == null) {
      // The address lost its season (nothing asked for one): say what is showing.
      seen.current = season;
      setUrlSeason(season);
      return;
    }
    seen.current = now;
    if (now !== season) follow(now);
  }, [urlSeason]); // eslint-disable-line react-hooks/exhaustive-deps
}

function useSunWorker() {
  const workerRef = useRef<Worker | null>(null);
  const seq = useRef(0);
  const run = useCallback((site: Garden['site'], dates: Date[], onProgress: (f: number) => void): Promise<SunMap> => {
    workerRef.current?.terminate();
    const w = new Worker(new URL('./sun.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    const id = ++seq.current;
    return new Promise((resolve, reject) => {
      w.onmessage = (e) => {
        if (e.data.id !== id) return;
        if (e.data.progress != null) onProgress(e.data.progress);
        if (e.data.map) {
          resolve(e.data.map);
          w.terminate();
        }
      };
      w.onerror = (e) => reject(e);
      // The shade model doesn't read the photo underlay (a large data URL) or the sky photos: don't copy them to the worker.
      w.postMessage({ id, site: { ...site, underlay: undefined, skyPhotos: undefined }, dates: dates.map((d) => d.toISOString()), hf: heightfieldFor(site) });
    });
  }, []);
  return run;
}

export function GardenProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<BootError | null>(null);
  const [server, setServer] = useState(false);
  const [garden, setGarden] = useState<Garden>(() => sampleGarden());
  const [weather, setWeather] = useState<WeatherBundle | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [irrigation, setIrrigation] = useState<IrrigationStatus | null>(null);
  const [seasonWeather, setSeasonWeather] = useState<SeasonWeather | null>(null);
  const [bedSensors, setBedSensors] = useState<Record<string, EntityReading>>({});
  // Age is judged each time the readings are polled, by the same rule the server uses.
  const { readings, staleSensors } = useMemo(() => {
    const now = Date.now();
    return { readings: freshValues(bedSensors, now), staleSensors: staleReadings(bedSensors, now) };
  }, [bedSensors]);
  const [tab, setTabState] = useState<Tab>(() => {
    try {
      const t = localStorage.getItem('jardin.tab');
      // 'simulate' now lives inside Plan.
      return t === 'simulate' ? 'plan' : TABS.includes(t as Tab) ? (t as Tab) : 'today';
    } catch {
      return 'today';
    }
  });
  const [selectedBedId, setSelectedBedId] = useState<string | null>(null);
  const [urlSeason, setUrlSeasonState] = useState<number | null>(null);
  const urlSeasonRef = useRef<number | null>(null);
  const setUrlSeason = useCallback((y: number | null) => {
    urlSeasonRef.current = y;
    setUrlSeasonState(y);
  }, []);
  const [pendingBrush, setPendingBrush] = useState<string | null>(null);
  const [pendingPlanting, setPendingPlanting] = useState<{ bedId: string; plantingId: string } | null>(null);
  const [linkReady, setLinkReady] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [conflict, setConflict] = useState<{ updatedAt: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [serverMissing, setServerMissing] = useState<string[]>([]);
  const [authRequired, setAuthRequired] = useState(false);
  const [toast, setToast] = useState<{ id: number; text: string; rev: number } | null>(null);
  const [sun, setSun] = useState<SunState>({ map: null, season: null, period: 'season', date: isoDate(new Date()), computing: false, progress: 0 });
  const runSun = useSunWorker();
  const runSeason = useSunWorker();
  /** Server version (updatedAt) the local garden is based on. */
  const baseVersion = useRef<string | null>(null);
  /** The garden object last persisted (or loaded); anything else is unsaved. */
  const savedGarden = useRef<Garden | null>(null);
  const conflictRef = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retries = useRef(0);
  /** Unsaved changes include something the user did (not just automatic bookkeeping like bed sun analysis). */
  const userEdits = useRef(false);

  // Views stay mounted between visits (App.tsx), so each tab also gets back its own scroll position.
  // Choosing the tab you're already on goes back to its top.
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const scrollMem = useRef<Partial<Record<Tab, number>>>({});
  const setTab = (t: Tab) => {
    if (t === tabRef.current) window.scrollTo(0, 0);
    else scrollMem.current[tabRef.current] = window.scrollY;
    setTabState(t);
    try {
      localStorage.setItem('jardin.tab', t);
    } catch {
      /* ignore */
    }
  };
  useLayoutEffect(() => {
    window.scrollTo(0, scrollMem.current[tab] ?? 0);
  }, [tab]);
  const [pendingSiteStep, setPendingSiteStep] = useState<SetupStepId | null>(null);
  const clearPendingSiteStep = useCallback(() => setPendingSiteStep(null), []);
  const openSiteStep = (s: SetupStepId) => {
    setPendingSiteStep(s);
    setTab('site');
  };

  // The page address (#/water?bed=…) names the tab, bed and season being shown: a notification or a
  // bookmark opens right there, and the address follows you as you move around.
  const applyTarget = (t: LinkTarget) => {
    setTab(t.tab);
    if (t.bed && gardenRef.current.beds.some((b) => b.id === t.bed)) setSelectedBedId(t.bed);
    // A link that names no season leaves the season alone (clearing it here would erase the one the
    // open page has just reported, and its address would lose it).
    if (t.season != null) setUrlSeason(t.season);
  };
  const applyTargetRef = useRef(applyTarget);
  applyTargetRef.current = applyTarget;
  useEffect(() => {
    if (!ready) return;
    const open = () => {
      const t = parseHash(window.location.hash);
      if (t) applyTargetRef.current(t);
    };
    open();
    setLinkReady(true);
    window.addEventListener('hashchange', open); // a link opened in a tab that is already running
    return () => window.removeEventListener('hashchange', open);
  }, [ready]);
  useEffect(() => {
    if (!linkReady) return;
    const hash = buildHash({ tab, bed: tabUsesBed(tab) ? (selectedBedId ?? undefined) : undefined, season: tabUsesSeason(tab) ? (urlSeason ?? undefined) : undefined });
    if (window.location.hash !== hash) window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
  }, [linkReady, tab, selectedBedId, urlSeason]);

  // Boot: detect server, load data. With a server that can't be reached, or that doesn't hand over
  // a garden, stop on an error screen instead: carrying on would show the built-in sample garden
  // and, in server mode, autosave it over the real one (no base version, so no conflict check).
  const boot = useCallback(async (opts: { offline?: boolean; fresh?: boolean } = {}) => {
    setBootError(null);
    // "Start a new garden" after the browser copy turned out unreadable: move it aside (never delete it).
    if (opts.fresh && api.localGardenText() != null && !api.setAsideLocalGarden()) {
      setBootError('local');
      return;
    }
    const { probe, health } = opts.offline ? { probe: 'static' as const, health: null } : await probeServer();
    if (probe === 'down') {
      setBootError('unreachable');
      return;
    }
    const s = probe === 'server';
    setServer(s);
    setServerMissing(s ? missingServerFeatures(health) : []);
    try {
      const g = await api.loadGarden(s);
      if (s && (!g?.site || !Array.isArray(g.beds))) throw new Error('The server did not return a garden');
      if (g) {
        const m = migrateGarden(g);
        baseVersion.current = g.updatedAt ?? null;
        // Save straight away if the migration corrected the location (the loaded copy then counts as unsaved).
        savedGarden.current = m.site.lat !== g.site.lat || m.site.lon !== g.site.lon ? g : m;
        gardenRef.current = m;
        setGarden(m);
      } else savedGarden.current = gardenRef.current;
    } catch (e) {
      console.error(e);
      // Server wants a token: the sign-in screen takes over (see setAuthHandler) and boots again after.
      if ((e as ApiError).status === 401) return;
      // Whatever is stored must not be replaced by the sample garden on the next autosave. Browser-only
      // mode only gets here when a garden IS stored but can't be read; with none stored it returns null.
      setBootError(s ? 'load' : 'local');
      return;
    }
    setReady(true);
  }, []);
  useEffect(() => {
    setAuthHandler(() => setAuthRequired(true));
    boot();
    return () => setAuthHandler(null);
  }, [boot]);

  // Undo/redo: snapshots of the garden, with rapid edits (drags, typing) coalesced.
  // Bookkeeping happens outside state updaters (StrictMode runs updaters twice).
  const gardenRef = useRef(garden);
  gardenRef.current = garden;
  const past = useRef<Garden[]>([]);
  const future = useRef<Garden[]>([]);
  const lastPush = useRef(0);
  /** Bumped by every change to the undo history; an "Undo" toast is only good while this is unchanged. */
  const editRev = useRef(0);
  const toastSeq = useRef(0);
  const [histV, setHistV] = useState(0);
  const commit = (next: Garden) => {
    gardenRef.current = next;
    setGarden(next);
  };
  const update = useCallback((fn: (g: Garden) => Garden, opts?: { history?: boolean }) => {
    const g = gardenRef.current;
    const next = fn(g);
    if (next === g) return;
    if (opts?.history !== false) {
      userEdits.current = true;
      editRev.current++;
      const now = Date.now();
      if (now - lastPush.current > 700) {
        past.current = [...past.current.slice(-79), g];
        future.current = [];
        setHistV((v) => v + 1);
      }
      lastPush.current = now;
    }
    commit(next);
  }, []);
  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    editRev.current++;
    future.current.push(gardenRef.current);
    lastPush.current = 0;
    commit(prev);
    setHistV((v) => v + 1);
  }, []);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    editRev.current++;
    past.current.push(gardenRef.current);
    lastPush.current = 0;
    commit(next);
    setHistV((v) => v + 1);
  }, []);
  const removeWithUndo = useCallback(
    (text: string, fn: (g: Garden) => Garden) => {
      if (fn(gardenRef.current) === gardenRef.current) return;
      // Its own undo step: never merged with an edit made a moment before, nor with the next one.
      lastPush.current = 0;
      update(fn);
      lastPush.current = 0;
      setToast({ id: ++toastSeq.current, text, rev: editRev.current });
    },
    [update],
  );
  const dismissToast = useCallback(() => setToast(null), []);
  const undoToast = useCallback(() => {
    // If anything else was edited since, undo would take back the wrong thing: just close the toast.
    if (toast && toast.rev === editRev.current) undo();
    setToast(null);
  }, [toast, undo]);
  // The toast goes away after a while, and as soon as the history moves on (any other edit, or Ctrl+Z).
  useEffect(() => {
    if (!toast) return;
    if (toast.rev !== editRev.current) return setToast(null);
    const t = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(t);
  }, [toast, garden]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  // Replace the local garden with the server's copy (after another device saved).
  const loadRemote = useCallback(async (message: string | null) => {
    const g = await api.loadGarden(true);
    if (!g) return;
    const m = migrateGarden(g);
    baseVersion.current = g.updatedAt ?? null;
    savedGarden.current = m;
    userEdits.current = false;
    past.current = [];
    future.current = [];
    lastPush.current = 0;
    commit(m);
    setHistV((v) => v + 1);
    setSaveState('saved');
    setNotice(message);
  }, []);

  // Saving: one request at a time, each carrying the latest garden and the server version it builds on
  // (so a slow upload can never land after a newer one, and another device's save is never silently
  // overwritten), retried with backoff while the server is unreachable, paused on a conflict.
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const persist = useCallback(
    (opts: { force?: boolean; keepalive?: boolean } = {}) => {
      saveChain.current = saveChain.current.then(async () => {
        const g = gardenRef.current;
        if (g === savedGarden.current) {
          setSaveState('saved');
          return;
        }
        if (conflictRef.current && !opts.force) return;
        if (retryTimer.current) clearTimeout(retryTimer.current);
        retryTimer.current = null;
        setSaveState('saving');
        try {
          const r = await api.saveGarden(server, g, { base: baseVersion.current, keepalive: opts.keepalive, overwrite: opts.force });
          if (r?.updatedAt) baseVersion.current = r.updatedAt;
          savedGarden.current = g;
          retries.current = 0;
          if (gardenRef.current === g) userEdits.current = false;
          setSaveState(gardenRef.current === g ? 'saved' : 'saving');
          // Edited (or undone) while this request was in flight: save the newer state too.
          if (gardenRef.current !== g) queueMicrotask(() => persist());
        } catch (e) {
          const err = e as ApiError;
          if (err.status === 409 && err.data?.conflict && !userEdits.current) {
            // Only automatic bookkeeping is pending (e.g. bed sun analysis cached by two open devices):
            // take the other device's version; anything that differs is recomputed and saved again.
            await loadRemote(null).catch(() => {});
            return;
          }
          if (err.status === 409 && err.data?.conflict) {
            conflictRef.current = true;
            setConflict({ updatedAt: err.data.updatedAt });
            setSaveState('conflict');
            return;
          }
          setSaveState('error');
          const delay = Math.min(60000, 4000 * 2 ** retries.current++);
          retryTimer.current = setTimeout(() => persist(), delay);
        }
      });
      return saveChain.current;
    },
    [server, loadRemote],
  );

  useEffect(() => {
    if (!ready || conflictRef.current) return;
    if (garden === savedGarden.current) {
      // e.g. undo straight back to what's already saved
      setSaveState('saved');
      return;
    }
    setSaveState('saving');
    const t = setTimeout(() => persist(), 700);
    return () => clearTimeout(t);
  }, [garden, ready, persist]);

  // Don't lose the last edit when the app is backgrounded or closed; pick up edits made on other
  // devices when coming back (and every minute while visible).
  useEffect(() => {
    if (!ready) return;
    const flush = () => {
      if (gardenRef.current !== savedGarden.current && !conflictRef.current) persist({ keepalive: true });
    };
    const check = async () => {
      if (server && document.visibilityState === 'visible') {
        // The server may have been restarted (or not) since the page opened: keep the "restart it" banner honest.
        api.health().then((h) => {
          const miss = missingServerFeatures(h);
          setServerMissing((prev) => (prev.join('|') === miss.join('|') ? prev : miss));
        }, () => {});
      }
      if (!server || conflictRef.current || document.visibilityState !== 'visible') return;
      if (gardenRef.current !== savedGarden.current) return; // local edits still on their way
      const v = await api.gardenVersion().catch(() => null);
      if (!v || !baseVersion.current || v.updatedAt === baseVersion.current) return;
      if (gardenRef.current !== savedGarden.current) return;
      await loadRemote('Updated with changes saved on another device.').catch(() => {});
    };
    const onVis = () => (document.visibilityState === 'hidden' ? flush() : check());
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flush);
    const t = setInterval(check, 60000);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flush);
      clearInterval(t);
    };
  }, [ready, server, persist, loadRemote]);

  const resolveConflict = useCallback(
    async (keep: 'mine' | 'theirs') => {
      const theirs = conflict?.updatedAt ?? null;
      conflictRef.current = false;
      setConflict(null);
      if (keep === 'theirs') {
        await loadRemote('Loaded the version saved on the other device.');
        return;
      }
      baseVersion.current = theirs;
      await persist({ force: true });
      setNotice('Saved your version over the other device’s changes. Their version is kept under Settings → Your data → Backups.');
    },
    [conflict, loadRemote, persist],
  );

  const login = useCallback(
    async (token: string) => {
      try {
        await api.login(token);
      } catch (e) {
        return (e as ApiError).message || 'Couldn’t sign in';
      }
      setAuthRequired(false);
      if (!ready) boot();
      else persist(); // edits made while signed out are waiting to be saved
      return null;
    },
    [ready, boot, persist],
  );

  const refreshWeather = useCallback(() => {
    setWeatherError(null);
    api.weather(server, garden.site.lat, garden.site.lon).then(setWeather, (e) => setWeatherError(String(e.message ?? e)));
  }, [server, garden.site.lat, garden.site.lon]);

  useEffect(() => {
    if (ready) refreshWeather();
  }, [ready, refreshWeather]);

  // Year-to-date weather for degree-day pest models (once per forecast refresh).
  useEffect(() => {
    if (!weather) return;
    api.seasonWeather(server, garden.site.lat, garden.site.lon, weather).then(setSeasonWeather, () => setSeasonWeather(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weather?.fetchedAt, server]);

  // Soil-moisture readings for every bed with a sensor.
  const sensorKey = garden.beds.map((b) => `${b.id}=${b.irrigation.moistureEntity ?? ''}`).join('|');
  useEffect(() => {
    if (!server) return;
    let live = true;
    const load = async () => {
      const out: Record<string, EntityReading> = {};
      for (const b of garden.beds) {
        if (!b.irrigation.moistureEntity) continue;
        out[b.id] = await api.value(b.irrigation.moistureEntity).catch(() => ({ value: null }));
      }
      if (live) setBedSensors(out);
    };
    load();
    const t = setInterval(load, 30000);
    return () => {
      live = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server, sensorKey]);

  // The garden's date. A forecast is for the site's time zone, so its "today" wins over this computer's.
  const todayIso = weather?.today ?? isoDate(new Date());
  const todayDate = useMemo(() => parseIso(todayIso), [todayIso]);

  const refreshIrrigation = useCallback(async () => {
    if (!server) return;
    try {
      setIrrigation(await api.irrigation());
    } catch {
      /* ignore */
    }
  }, [server]);

  useEffect(() => {
    if (!server) return;
    refreshIrrigation();
    const t = setInterval(refreshIrrigation, 15000);
    return () => clearInterval(t);
  }, [server, refreshIrrigation]);

  // LiDAR scan: fetched once from the server cache, then projected onto the map whenever the map frame moves.
  const lref = garden.site.lidar;
  const lidarKey = server && lref ? `${lref.source}|${lref.lat}|${lref.lon}|${lref.radiusM}` : '';
  const [lidarGrid, setLidarGrid] = useState<LidarGrid | null>(null);
  const [lidarStatus, setLidarStatus] = useState<{ loading: boolean; error: string | null }>({ loading: false, error: null });
  useEffect(() => {
    if (!lidarKey || !lref) {
      setLidarGrid(null);
      return;
    }
    let alive = true;
    setLidarStatus({ loading: true, error: null });
    api.lidar(lref.lat, lref.lon, lref.radiusM, lref.source).then(
      (p) => {
        if (!alive) return;
        setLidarGrid(decodeLidar(p));
        setLidarStatus({ loading: false, error: null });
      },
      (e) => alive && setLidarStatus({ loading: false, error: e.message }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lidarKey]);
  const frameKey = JSON.stringify([garden.site.geo, garden.site.northDeg, garden.site.lat, garden.site.lon]);
  const hfV = useRef(0);
  const hf = useMemo(() => {
    const h = lidarGrid ? toHeightfield(garden.site, lidarGrid) : null;
    setHeightfield(h);
    hfV.current++;
    return h;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lidarGrid, frameKey]);

  // Sun analysis: recompute when the site geometry or the chosen period changes.
  // (The photo placement — geo, underlay — doesn't change traced shading, so dragging the photo stays cheap;
  // with a LiDAR scan it does move the scan under the map, so it counts then.)
  // (Sky photos are left out too: adding, placing or re-reading one must not start two full sun recomputes.)
  const siteKey = sunInputsKey(garden.site, hfV.current);
  const year = new Date().getFullYear();
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      setSun((s) => ({ ...s, computing: true, progress: 0 }));
      const dates = periodDates(garden.site, sun.period, year, new Date(sun.date + 'T12:00:00'));
      runSun(garden.site, dates, (f) => setSun((s) => ({ ...s, progress: f }))).then(
        (map) => setSun((s) => ({ ...s, map, computing: false, progress: 1 })),
        () => setSun((s) => ({ ...s, computing: false })),
      );
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey, sun.period, sun.date, ready]);

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      runSeason(garden.site, periodDates(garden.site, 'season', year), () => {}).then((season) => setSun((s) => ({ ...s, season })));
    }, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey, ready]);

  // Cache each bed's season sun exposure on the bed (used by the irrigation model on the server).
  const bedsKey = garden.beds.map((b) => `${b.id}:${b.x},${b.y},${b.widthFt},${b.lengthFt},${b.rotDeg ?? 0}`).join('|');
  const photosKey = (garden.site.skyPhotos ?? []).map((p) => `${p.id}:${p.x},${p.y},${p.result?.sunHours}`).join('|');
  useEffect(() => {
    const m = sun.season;
    if (!m) return;
    let changed = false;
    const beds = garden.beds.map((b) => {
      let sum = 0;
      let dli = 0;
      let n = 0;
      for (const [x, y] of bedSquareCentres(b)) {
        const c = Math.min(m.cols - 1, Math.max(0, Math.floor(x / m.cellFt)));
        const r = Math.min(m.rows - 1, Math.max(0, Math.floor(y / m.cellFt)));
        sum += m.sunHours[r * m.cols + c];
        dli += m.dli[r * m.cols + c];
        n++;
      }
      const a: NonNullable<typeof b.analysis> = { sunHours: sum / Math.max(1, n), maxSunHours: m.maxSunHours, dli: dli / Math.max(1, n), computedAt: new Date().toISOString(), source: 'model' };
      // A sky photo taken in the bed is a measurement — it wins over the model.
      const shots = (garden.site.skyPhotos ?? []).filter((p) => p.result && photoInBed(p, b));
      if (shots.length) {
        const avg = (f: (p: (typeof shots)[number]) => number) => shots.reduce((s, p) => s + f(p), 0) / shots.length;
        const modelHours = a.sunHours;
        a.sunHours = avg((p) => p.result!.sunHours);
        a.maxSunHours = avg((p) => p.result!.maxSunHours);
        if (modelHours > 0) a.dli *= a.sunHours / modelHours;
        a.source = 'photo';
      }
      if (!b.analysis || b.analysis.source !== a.source || Math.abs(b.analysis.sunHours - a.sunHours) > 0.05 || Math.abs(b.analysis.maxSunHours - a.maxSunHours) > 0.05) {
        changed = true;
        return { ...b, analysis: a };
      }
      return b;
    });
    if (changed) update((g) => ({ ...g, beds: g.beds.map((b) => beds.find((x) => x.id === b.id) ?? b) }), { history: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sun.season, bedsKey, photosKey]);

  const setSunPeriod = useCallback((period: SunPeriod, date?: string) => setSun((s) => ({ ...s, period, date: date ?? s.date })), []);

  const agendaRisks = useMemo(
    () => (weather ? applyMarks(agendaRiskItems(garden, weather, seasonWeather ?? undefined), garden.agendaMarks, weather.today) : []),
    [garden, weather, seasonWeather],
  );

  const openBedsWithPlant = useCallback((plantId: string, season?: number) => {
    if (season != null) setUrlSeason(season);
    setPendingBrush(plantId);
    setTab('beds');
  }, [setTab]);
  const openBedsAtPlanting = useCallback((bedId: string, plantingId: string, season: number) => {
    setSelectedBedId(bedId);
    setUrlSeason(season);
    setPendingPlanting({ bedId, plantingId });
    setTab('beds');
  }, [setTab]);

  const value = useMemo<Ctx>(
    () => ({
      ready, bootError, boot, authRequired, login, server, garden, update, weather, weatherError, refreshWeather, seasonWeather, todayIso, todayDate, agendaRisks, readings, staleSensors, sun, setSunPeriod, irrigation, refreshIrrigation,
      tab, setTab, openSiteStep, pendingSiteStep, clearPendingSiteStep, selectedBedId, setSelectedBedId, urlSeason, setUrlSeason, urlSeasonRef, pendingBrush, setPendingBrush, openBedsWithPlant, pendingPlanting, setPendingPlanting, openBedsAtPlanting, saveState, undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0,
      removeWithUndo, toast: toast && { id: toast.id, text: toast.text }, undoToast, dismissToast, serverMissing,
      conflict, resolveConflict, notice, clearNotice: () => setNotice(null),
      lidar: { grid: lidarGrid, hf, ...lidarStatus },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, bootError, boot, authRequired, login, server, garden, weather, weatherError, seasonWeather, todayIso, todayDate, agendaRisks, readings, staleSensors, sun, irrigation, tab, pendingSiteStep, clearPendingSiteStep, selectedBedId, urlSeason, pendingBrush, openBedsWithPlant, pendingPlanting, openBedsAtPlanting, saveState, refreshWeather, refreshIrrigation, histV, lidarGrid, hf, lidarStatus, conflict, resolveConflict, notice, toast, undoToast, dismissToast, removeWithUndo, serverMissing],
  );
  return <GardenCtx.Provider value={value}>{children}</GardenCtx.Provider>;
}
