// The garden itself: loading it, editing it, taking edits back and keeping it saved.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Garden } from '../../core/model/types.ts';
import { migrateGarden } from '../../core/gardenfile/migrate.ts';
import { sampleGarden } from '../../core/gardenfile/sample.ts';
import { missingServerFeatures } from '../../core/shared/serverFeatures.ts';
import { api, probeServer, setAuthHandler, type ApiError } from '../api.ts';
import { EditHistory } from './history.ts';
import { Saver, type Conflict, type SaveState } from './saver.ts';

/**
 * Why the garden couldn't be loaded at startup: the server isn't answering, it answered without a
 * usable garden, or the copy kept in this browser (browser-only mode) can't be read.
 */
export type BootError = 'unreachable' | 'load' | 'local';

const CHECK_MS = 60_000;
const TOAST_MS = 9000;

export function useGardenFile() {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<BootError | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [server, setServer] = useState(false);
  const [serverMissing, setServerMissing] = useState<string[]>([]);
  const [garden, setGarden] = useState<Garden>(() => sampleGarden());
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; revision: number } | null>(null);

  const [history] = useState(() => new EditHistory());
  // The newest garden, for code that runs between renders (several edits in one event, a save under way).
  const latest = useRef(garden);
  const serverRef = useRef(false);
  const show = useCallback((g: Garden) => {
    latest.current = g;
    setGarden(g);
  }, []);

  const [saver] = useState(
    () =>
      new Saver({
        current: () => latest.current,
        send: (g, opts) => api.saveGarden(serverRef.current, g, opts),
        takeTheirs: () => loadTheirs(null),
        onState: setSaveState,
        onConflict: setConflict,
      }),
  );

  async function loadTheirs(message: string | null) {
    const stored = await api.loadGarden(true);
    if (!stored) return;
    const g = migrateGarden(stored);
    history.clear();
    show(g);
    saver.loaded(g, stored.updatedAt ?? null);
    setNotice(message);
  }

  // With a server that can't be reached, or that doesn't hand over a garden, stop on an error screen:
  // carrying on would show the sample garden and then save it over the real one.
  const boot = useCallback(
    async (opts: { offline?: boolean; fresh?: boolean } = {}) => {
      setBootError(null);
      // "Start a new garden" after the browser copy turned out unreadable: move it aside, never delete it.
      if (opts.fresh && api.localGardenText() != null && !api.setAsideLocalGarden()) return setBootError('local');
      const { probe, health } = opts.offline ? { probe: 'static' as const, health: null } : await probeServer();
      if (probe === 'down') return setBootError('unreachable');
      const isServer = probe === 'server';
      serverRef.current = isServer;
      setServer(isServer);
      setServerMissing(isServer ? missingServerFeatures(health) : []);
      try {
        const stored = await api.loadGarden(isServer);
        if (isServer && (!stored?.site || !Array.isArray(stored.beds))) throw new Error('The server did not return a garden');
        if (stored) show(migrateGarden(stored));
        const { site } = latest.current;
        // Opening an old file can correct its location: that counts as a change, so it is saved.
        const moved = !!stored && (site.lat !== stored.site.lat || site.lon !== stored.site.lon);
        saver.loaded(moved ? stored : latest.current, stored?.updatedAt ?? null);
        if (moved) saver.edited(false);
      } catch (e) {
        // The server wants a token: the sign-in screen takes over and boots again after.
        if ((e as ApiError).status === 401) return;
        console.error(e);
        return setBootError(isServer ? 'load' : 'local');
      }
      setReady(true);
    },
    [saver, show],
  );
  useEffect(() => {
    setAuthHandler(() => setAuthRequired(true));
    void boot();
    return () => setAuthHandler(null);
  }, [boot]);

  const login = useCallback(
    /** Resolves to what went wrong, or null when it worked. */
    async (token: string): Promise<string | null> => {
      try {
        await api.login(token);
      } catch (e) {
        return (e as ApiError).message || 'Couldn’t sign in';
      }
      setAuthRequired(false);
      if (!ready) void boot();
      else void saver.save(); // edits made while signed out are waiting
      return null;
    },
    [ready, boot, saver],
  );

  const actions = useMemo(() => {
    /** `history: false` is for bookkeeping the user did not ask for. */
    const update = (fn: (g: Garden) => Garden, opts?: { history?: boolean }) => {
      const before = latest.current;
      const next = fn(before);
      if (next === before) return;
      const byUser = opts?.history !== false;
      if (byUser) history.record(before);
      show(next);
      saver.edited(byUser);
    };
    const step = (go: 'undo' | 'redo') => () => {
      const g = history[go](latest.current);
      if (!g) return;
      show(g);
      saver.edited(true);
    };
    return {
      update,
      undo: step('undo'),
      redo: step('redo'),
      /** Delete something as an undo step of its own, and offer for a few seconds to take it back. */
      removeWithUndo(text: string, fn: (g: Garden) => Garden) {
        if (fn(latest.current) === latest.current) return;
        history.endStep();
        update(fn);
        history.endStep();
        setToast({ id: history.revision, text, revision: history.revision });
      },
      dismissToast: () => setToast(null),
      clearNotice: () => setNotice(null),
    };
  }, [history, saver, show]);

  const { undo, redo } = actions;
  const undoToast = useCallback(() => {
    // If anything else was edited since, undo would take back the wrong thing: just close the message.
    if (toast?.revision === history.revision) undo();
    setToast(null);
  }, [toast, history, undo]);
  useEffect(() => {
    if (!toast) return;
    if (toast.revision !== history.revision) return setToast(null);
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast, garden, history]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || (key !== 'z' && key !== 'y')) return;
      e.preventDefault();
      (key === 'y' || e.shiftKey ? redo : undo)();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  // Don't lose the last edit when the page is hidden or closed; pick up edits made on other devices when
  // it comes back, and every minute while it is visible.
  useEffect(() => {
    if (!ready) return;
    const flush = () => {
      if (saver.dirty && !saver.paused) void saver.save({ keepalive: true });
    };
    const check = async () => {
      if (!server || document.visibilityState !== 'visible') return;
      // The server may have been restarted since the page opened: keep the "restart it" banner honest.
      api.health().then((h) => {
        const missing = missingServerFeatures(h);
        setServerMissing((old) => (old.join('|') === missing.join('|') ? old : missing));
      }, () => {});
      const waiting = () => saver.dirty || saver.paused;
      if (waiting()) return;
      const stored = await api.gardenVersion().catch(() => null);
      if (!stored || !saver.base || stored.updatedAt === saver.base || waiting()) return;
      await loadTheirs('Updated with changes saved on another device.').catch(() => {});
    };
    const onVisibility = () => (document.visibilityState === 'hidden' ? flush() : void check());
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    const t = setInterval(check, CHECK_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, server]);

  const resolveConflict = useCallback(async (keep: 'mine' | 'theirs') => {
    if (keep === 'theirs') {
      await saver.keepTheirs().then(
        () => setNotice('Loaded the version saved on the other device.'),
        () => setNotice('Couldn’t load the other device’s version. Try again when the server answers.'),
      );
      return;
    }
    await saver.keepMine();
    setNotice('Saved your version over the other device’s changes. Their version is kept under Settings → Your data → Backups.');
  }, [saver]);

  const { canUndo, canRedo } = history;
  return useMemo(
    () => ({
      /** The garden is loaded; until then nothing is shown or saved. */
      ready, bootError, boot, authRequired, login,
      /** Jardin's server is behind this page (otherwise the garden lives in this browser). */
      server,
      /** What this page relies on that the running server is too old to have. */
      serverMissing,
      garden, ...actions, canUndo, canRedo, toast, undoToast, saveState, conflict, resolveConflict,
      /** A short message for the top of the page. */
      notice,
    }),
    [ready, bootError, boot, authRequired, login, server, serverMissing, garden, actions, canUndo, canRedo, toast, undoToast, saveState, conflict, resolveConflict, notice],
  );
}
