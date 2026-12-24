import { useGarden } from './state/garden.tsx';
import type { Tab } from './state/useNavigation.ts';
import { TodayView } from './views/today/TodayView.tsx';
import { HealthView } from './views/HealthView.tsx';
import { JournalView } from './views/JournalView.tsx';
import { BedsView } from './views/beds/BedsView.tsx';
import { PlanView } from './views/PlanView.tsx';
import { WaterView } from './views/WaterView.tsx';
import { ForecastView } from './views/ForecastView.tsx';
import { SettingsView } from './views/settings/SettingsView.tsx';
import { Icon, type IconName } from './components/Icon.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LoginScreen } from './components/LoginScreen.tsx';
import { api } from './api.ts';
import { APP_VERSION } from '../core/shared/serverFeatures.ts';
import { Status } from './components/Field.tsx';
import { Activity, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { cToF } from '../core/shared/util.ts';
import { WEATHER_CODES } from '../core/weather/weather.ts';

// Site & sun (LiDAR, 360° sky photos, photo height measurement, map survey) loads on demand (8.1).
const SiteView = lazy(() => import('./views/site/SiteView.tsx').then((m) => ({ default: m.SiteView })));

const TABS: { id: Tab; label: string; short?: string; icon: IconName; inMore?: boolean }[] = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'beds', label: 'Beds', icon: 'beds' },
  { id: 'plan', label: 'Plan', icon: 'plan', inMore: true },
  { id: 'water', label: 'Water', icon: 'water' },
  { id: 'journal', label: 'Journal', icon: 'journal', inMore: true },
  { id: 'health', label: 'Health', icon: 'health', inMore: true },
  { id: 'site', label: 'Site & sun', short: 'Site', icon: 'site', inMore: true },
];

// The phone's bottom bar has room for Today · Beds · Water · More; Weather lives in the topbar pill.
const MORE_TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'plan', label: 'Plan', icon: 'plan' },
  { id: 'journal', label: 'Journal', icon: 'journal' },
  { id: 'health', label: 'Health', icon: 'health' },
  { id: 'site', label: 'Site & sun', icon: 'site' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

const TAB_LABELS: Record<Tab, string> = {
  today: 'Today',
  beds: 'Beds',
  plan: 'Plan',
  water: 'Water',
  journal: 'Journal',
  health: 'Health',
  site: 'Site & sun',
  forecast: 'Weather',
  settings: 'Settings',
};

const VIEWS: Record<Tab, () => ReactNode> = {
  today: () => <TodayView />,
  site: () => (
    <Suspense fallback={<div className="view"><p className="muted">Loading Site &amp; sun…</p></div>}>
      <SiteView />
    </Suspense>
  ),
  beds: () => <BedsView />,
  plan: () => <PlanView />,
  water: () => <WaterView />,
  forecast: () => <ForecastView />,
  health: () => <HealthView />,
  journal: () => <JournalView />,
  settings: () => <SettingsView />,
};
const VIEW_ORDER = Object.keys(VIEWS) as Tab[];

function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function App() {
  const { ready, bootError, boot, authRequired, login, tab, setTab, garden, weather, weatherError, agendaRisks, saveState, server, undo, redo, canUndo, canRedo, conflict, resolveConflict, notice, clearNotice, toast, undoToast, dismissToast, serverMissing } = useGarden();
  // "The server is older than this page" can be closed for now; it comes back on the next load.
  const [serverNoteClosed, setServerNoteClosed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Views are mounted on first visit and then kept (hidden) while you are elsewhere, so the date scrubber,
  // selections, filters, a half-written journal entry or simulation results are still there when you
  // come back. A hidden view runs no effects (no timers, polls or key handlers) until it is shown again.
  const [visited, setVisited] = useState<ReadonlySet<Tab>>(() => new Set([tab]));
  if (!visited.has(tab)) setVisited(new Set([...visited, tab]));
  const today = weather?.daily.find((d) => d.date === weather.today);
  const wc = today ? WEATHER_CODES[today.weatherCode ?? -1] : undefined;
  const hasHealthDot = agendaRisks.length > 0;
  const inMoreActive = MORE_TABS.some((m) => m.id === tab);

  useEffect(() => {
    setMoreOpen(false);
  }, [tab]);
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMoreOpen(false);
      document.querySelector<HTMLElement>('.tab-more')?.focus();
    };
    const onResize = () => {
      if (window.innerWidth > 900) setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [moreOpen]);
  if (authRequired) return <LoginScreen login={login} />;
  if (bootError === 'local')
    return (
      <div className="boot boot-error" role="alert">
        <Icon name="sprout" size={28} />
        <h1>Can’t read the garden saved in this browser</h1>
        <p>It is still there, untouched, and nothing new will be saved over it until you choose. Download it first if you want to try to recover it.</p>
        <div className="row gap wrap">
          <button className="primary" onClick={() => boot({ offline: true })}>Try again</button>
          <button onClick={() => downloadText('jardin-unreadable-browser-copy.json', api.localGardenText() ?? '')}>Download the unreadable copy</button>
        </div>
        <p className="small">
          <button className="link" onClick={() => { if (confirm('Start with a new sample garden? The unreadable copy is moved aside inside this browser, not deleted.')) boot({ offline: true, fresh: true }); }}>Start a new garden</button>
        </p>
      </div>
    );
  if (bootError)
    return (
      <div className="boot boot-error" role="alert">
        <Icon name="sprout" size={28} />
        <h1>{bootError === 'unreachable' ? 'Can’t reach the Jardin server' : 'Couldn’t load your garden'}</h1>
        <p>
          {bootError === 'unreachable'
            ? 'It may be restarting or still starting up. Nothing has been changed.'
            : 'The server answered, but not with your garden. Nothing has been changed. If this keeps happening, check the server log.'}
        </p>
        <button className="primary" onClick={() => boot()}>Try again</button>
        {bootError === 'unreachable' && (
          <p className="small">
            <button className="link" onClick={() => boot({ offline: true })}>Open without the server</button> — uses a separate copy kept in this browser only.
          </p>
        )}
      </div>
    );
  if (!ready) return <div className="boot"><Icon name="sprout" size={28} /> Loading Jardin…</div>;
  const saveLabel = { saving: 'Saving…', error: 'Not saved — retrying', conflict: 'Not saved', saved: 'Saved' }[saveState];
  return (
    <div className="app">
      {/* The address hash names the page being shown (#/beds…), so move focus without touching it. */}
      <a href="#main-content" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to main content</a>
      <header className="topbar">
        <button className="brand" onClick={() => setTab('today')} title={`Today · Jardin v${APP_VERSION}`}>
          <Icon name="sprout" size={20} className="brand-mark" /> Jardin <span className="brand-ver tabular">v{APP_VERSION}</span> <span className="brand-site">{garden.site.name}</span>
        </button>
        <nav className="tabs" aria-label="Sections">
          {TABS.map((t) => {
            const dot = t.id === 'health' && hasHealthDot;
            const cls = [tab === t.id ? 'active' : '', t.inMore ? 'in-more' : ''].filter(Boolean).join(' ');
            return (
              <button key={t.id} aria-label={dot ? `${t.label} (alert)` : t.label} aria-current={tab === t.id ? 'page' : undefined} className={cls} onClick={() => setTab(t.id)}>
                <Icon name={t.icon} /> <span className="tab-label">{t.label}</span><span className="tab-short" aria-hidden="true">{t.short ?? t.label}</span>
                {dot && <span className="nav-dot" aria-hidden="true" />}
              </button>
            );
          })}
          <button
            type="button"
            className={`tab-more ${inMoreActive || moreOpen ? 'active' : ''}`}
            aria-label={hasHealthDot ? 'More (alert)' : 'More'}
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            onClick={() => setMoreOpen((o) => !o)}
          >
            <Icon name="more" /> <span className="tab-label">More</span><span className="tab-short" aria-hidden="true">More</span>
            {hasHealthDot && <span className="nav-dot" aria-hidden="true" />}
          </button>
        </nav>
        {moreOpen && (
          <>
            <div className="more-backdrop" onClick={() => setMoreOpen(false)} aria-hidden="true" />
            <div className="more-sheet" role="menu" aria-label="More sections">
              {MORE_TABS.map((m) => {
                const dot = m.id === 'health' && hasHealthDot;
                return (
                  <button
                    key={m.id}
                    role="menuitem"
                    aria-label={dot ? `${m.label} (alert)` : m.label}
                    aria-current={tab === m.id ? 'page' : undefined}
                    className={`more-item ${tab === m.id ? 'active' : ''}`}
                    onClick={() => { setTab(m.id); setMoreOpen(false); }}
                  >
                    <Icon name={m.icon} />
                    <span className="grow">{m.label}</span>
                    {dot && <span className="nav-dot" aria-hidden="true" />}
                  </button>
                );
              })}
              <p className="more-version muted small tabular" role="presentation">Jardin v{APP_VERSION}</p>
            </div>
          </>
        )}
        <div className="topbar-right">
          {(canUndo || canRedo) && (
            <span className="undo">
              <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" /></button>
              <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon name="redo" /></button>
            </span>
          )}
          {saveState !== 'saved' && (
            <span className={`save-state ${saveState}`} title={server ? 'Saving to the Jardin server' : 'Saving in this browser'} role="status">
              <span className="save-dot" aria-hidden="true" /> <span className="save-label">{saveLabel}</span>
            </span>
          )}
          <button
            className={`wx-chip ${tab === 'forecast' ? 'active' : ''}`}
            onClick={() => setTab('forecast')}
            aria-current={tab === 'forecast' ? 'page' : undefined}
            title={today ? `${wc?.[0] ?? 'Weather'} today — open the forecast` : weatherError ? 'Weather unavailable — open the forecast' : 'Open the forecast'}
          >
            {today ? (
              <>
                <span aria-hidden="true">{wc?.[1]}</span> <span className="tabular">{cToF(today.tMaxC).toFixed(0)}°<span className="muted">/{cToF(today.tMinC).toFixed(0)}°</span></span>
              </>
            ) : (
              <>
                <Icon name="weather" size={15} /> <span>Weather</span>
              </>
            )}
          </button>
          <button className={`icon-btn settings-topbar-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')} title="Settings" aria-label="Settings" aria-current={tab === 'settings' ? 'page' : undefined}><Icon name="settings" /></button>
        </div>
      </header>
      {conflict && (
        <div className="app-banner warning" role="alert">
          <span className="grow">
            <b>This garden was changed on another device</b> while you were editing here. Your latest changes aren’t saved yet.
          </span>
          <button className="primary small" onClick={() => resolveConflict('theirs')} title="Discards the unsaved changes made here">Load their version</button>
          <button className="small" onClick={() => { if (confirm('Save your version over the other device’s changes? Theirs is kept as a backup in Settings.')) resolveConflict('mine'); }}>Keep mine</button>
        </div>
      )}
      {server && serverMissing.length > 0 && !serverNoteClosed && (
        <div className="app-banner warning" role="alert">
          <span className="grow">
            <b>Restart the Jardin server.</b> It is older than this page and doesn’t have: {serverMissing.join('; ')}. Until it is restarted
            {serverMissing.length > 1 ? ' those protections are' : ' that protection is'} off.
          </span>
          <button className="small" onClick={() => setServerNoteClosed(true)}>Dismiss</button>
        </div>
      )}
      {notice && !conflict && (
        <div className="app-banner" role="status">
          <span className="grow">{notice}</span>
          <button className="small" onClick={clearNotice}>Dismiss</button>
        </div>
      )}
      <main id="main-content" tabIndex={-1}>
        {/* A boundary per view: one that crashes shows a card, the rest of the app keeps working, and it tries again when you come back to it. */}
        {VIEW_ORDER.filter((t) => visited.has(t)).map((t) => (
          <Activity key={t} mode={t === tab ? 'visible' : 'hidden'}>
            <ErrorBoundary resetKey={t === tab ? 'shown' : 'hidden'} label={TAB_LABELS[t]}>
              {VIEWS[t]()}
            </ErrorBoundary>
          </Activity>
        ))}
      </main>
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          <Status tone="info">{toast.text}</Status>
          <button className="small" onClick={undoToast}><Icon name="undo" size={14} /> Undo</button>
          <button className="small toast-close" onClick={dismissToast} aria-label="Dismiss">✕</button>
        </div>
      )}
    </div>
  );
}
