import { useEffect, useRef, useState } from 'react';
import type { Site } from '../../core/types.ts';
import { useGarden } from '../store.tsx';
import { api, type BackupInfo, type ClaudeStatusInfo, type HaStatus, type PushoverStatus } from '../api.ts';
import { SensorsSection, SoilProbesSection } from '../sensors.tsx';
import { frostDatesStale } from '../../core/weather.ts';
import { useFrostEstimate } from '../frost.ts';
import { PageHeader } from '../components/Page.tsx';
import { StatusCard } from '../components/StatusCard.tsx';
import { migrateGarden, sampleGarden, withFrostDates } from '../../core/defaults.ts';
import { sunTimes } from '../../core/solar.ts';
import { Field, NumberInput, Status } from '../components/Field.tsx';
import { fmtTime } from '../format.ts';
import { appLink } from '../../core/links.ts';
import { APP_VERSION } from '../../core/serverFeatures.ts';
import { MAX_BACKUP_FILE_BYTES, buildFullBackup, exportableGarden, keepNotify, parseBackup, uploadPhotos } from '../../core/fullbackup.ts';
import { claudeCardStatus, haCardStatus, notifyCardStatus } from '../settingsStatus.ts';
import { loadTheme, saveTheme, type ThemeChoice } from '../prefs.ts';

/** The jump list. Sensors and Notifications only exist with the server. */
const SECTIONS: { id: string; label: string; server?: boolean }[] = [
  { id: 'set-location', label: 'Location & frost' },
  { id: 'set-display', label: 'Appearance' },
  { id: 'set-ha', label: 'Home Assistant' },
  { id: 'set-sensors', label: 'Sensors', server: true },
  { id: 'set-soil-probes', label: 'Soil sensors', server: true },
  { id: 'set-notify', label: 'Notifications', server: true },
  { id: 'set-claude', label: 'Claude' },
  { id: 'set-data', label: 'Backups & data' },
];

function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  if (el instanceof HTMLDetailsElement && !el.open) el.open = true;
  el.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

export function SettingsView() {
  const { server } = useGarden();
  return (
    <div className="view settings-view">
      <PageHeader title="Settings" sub={<span className="tabular">Jardin v{APP_VERSION}</span>} />
      <nav className="settings-jump" aria-label="Settings sections">
        {SECTIONS.filter((s) => server || !s.server).map((s) => (
          <button key={s.id} className="chip" onClick={() => jumpTo(s.id)}>{s.label}</button>
        ))}
      </nav>
      <LocationSection />
      <DisplaySection />
      <HaSection />
      <SensorsSection />
      <SoilProbesSection />
      <NotifySection />
      <ClaudeSection />
      <DataSection />
      <p className="muted small tabular app-version">Jardin v{APP_VERSION} · {server ? 'Connected to Jardin server' : 'Browser-only mode'}</p>
    </div>
  );
}

/** Garden name, where it is, the lot and north (mostly set on Site & sun), and the frost dates. */
function LocationSection() {
  const { garden, update, weather, openSiteStep } = useGarden();
  const site = garden.site;
  const setSite = (patch: Partial<Site>) =>
    update((g) => {
      const site = { ...g.site, ...patch };
      // Moving the location more than ~500 m means the photo placement no longer applies.
      const geo = g.site.geo;
      if (geo && (patch.lat != null || patch.lon != null) && Math.hypot(site.lat - geo.lat, (site.lon - geo.lon) * Math.cos((site.lat * Math.PI) / 180)) > 0.0045) site.geo = undefined;
      return { ...g, site };
    });
  /** Hand-entered frost dates: planned crops move with them. */
  const setFrost = (patch: Partial<Pick<Site, 'lastFrost' | 'firstFrost'>>) =>
    update((g) => withFrostDates(g, { ...patch, frostAt: { lat: g.site.lat, lon: g.site.lon } }).garden);
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const frost = useFrostEstimate();

  const locate = () => {
    setGeoErr(null);
    navigator.geolocation?.getCurrentPosition(
      (p) => setSite({ lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4) }),
      (e) => setGeoErr(e.message),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const now = new Date();
  const st = sunTimes(now.getFullYear(), now.getMonth(), now.getDate(), site.lat, site.lon);
  const toMD = (v: string) => v.slice(5);
  const fromMD = (md: string) => `${now.getFullYear()}-${md}`;

  return (
    <section id="set-location" className="card">
      <h3>Location &amp; frost</h3>
      <Field label="Garden name"><input value={site.name} onChange={(e) => setSite({ name: e.target.value })} /></Field>
      <div className="setting-row">
        <div>
          <div className="field-label">Where it is</div>
          <div className="tabular">{Math.abs(site.lat).toFixed(4)}° {site.lat >= 0 ? 'N' : 'S'}, {Math.abs(site.lon).toFixed(4)}° {site.lon >= 0 ? 'E' : 'W'}{site.geo ? <span className="muted small"> · from your lot on the aerial photo</span> : null}</div>
          <div className="muted small">
            {site.boundary ? `Lot traced on the map (${site.boundary.length} corners, ${site.widthFt}×${site.depthFt} ft overall)` : `Lot ${site.widthFt}×${site.depthFt} ft`} · north {site.northDeg}° from the top of the map
          </div>
        </div>
        <button onClick={() => openSiteStep('yard')}>Open on Site &amp; sun</button>
      </div>

      <h4>Frost dates</h4>
      <p className="muted small">Every sowing, seed-starting, planting-out and harvest date is counted from these; planned crops move when they change.</p>
      {frostDatesStale(site) && !frost.msg && <Status tone="warning">These weren’t worked out for your location yet.</Status>}
      <div className="grid2">
        <Field label="Average last spring frost"><input type="date" value={fromMD(site.lastFrost)} onChange={(e) => e.target.value && setFrost({ lastFrost: toMD(e.target.value) })} /></Field>
        <Field label="Average first fall frost"><input type="date" value={fromMD(site.firstFrost)} onChange={(e) => e.target.value && setFrost({ firstFrost: toMD(e.target.value) })} /></Field>
      </div>
      <div className="row gap wrap">
        <button onClick={() => frost.run(site.lat, site.lon)} disabled={frost.busy}>{frost.busy ? 'Reading 10 years of local weather…' : 'Estimate from local weather history'}</button>
        {frost.msg && <Status tone={frost.msg.tone}>{frost.msg.text}</Status>}
      </div>

      <details className="sub-details">
        <summary className="small">Enter coordinates, lot size and north by hand</summary>
        <div className="grid2">
          <Field label="Latitude"><NumberInput value={site.lat} step={0.0001} min={-89} max={89} onChange={(v) => setSite({ lat: v })} /></Field>
          <Field label="Longitude"><NumberInput value={site.lon} step={0.0001} min={-180} max={180} onChange={(v) => setSite({ lon: v })} /></Field>
        </div>
        <button className="small" onClick={locate}>Use this device’s location</button>
        {geoErr && <Status tone="critical">{geoErr}</Status>}
        <p className="muted small">Moving the garden more than about 500 m un-pins the aerial photo, so you’d trace the lot again.</p>
        {!site.boundary && (
          <div className="grid2">
            <Field label="Lot width (left–right)"><NumberInput value={site.widthFt} min={10} max={1000} suffix="ft" onChange={(v) => setSite({ widthFt: v })} /></Field>
            <Field label="Lot depth (top–bottom)"><NumberInput value={site.depthFt} min={10} max={1000} suffix="ft" onChange={(v) => setSite({ depthFt: v })} /></Field>
          </div>
        )}
        <Field label="North on the map" hint="Bearing clockwise from the top of the map where true north points. Use a phone compass standing at the property facing the map's 'up' direction, then enter 360 − heading.">
          <NumberInput value={site.northDeg} min={0} max={359} suffix="°" onChange={(v) => setSite({ northDeg: ((v % 360) + 360) % 360 })} />
          <input type="range" min={0} max={359} value={site.northDeg} onChange={(e) => setSite({ northDeg: +e.target.value })} aria-label="North bearing" />
        </Field>
      </details>
      <p className="muted small">Today: sunrise {st.sunrise ? fmtTime(st.sunrise.getTime(), weather?.timezone) : '—'}, sunset {st.sunset ? fmtTime(st.sunset.getTime(), weather?.timezone) : '—'}{weather ? ` (${weather.timezone})` : ''}, {st.dayLengthH.toFixed(1)} h of daylight, noon sun {st.noonElevation.toFixed(0)}° high.</p>
    </section>
  );
}

/** Light, dark or the device's setting — per browser (a phone outdoors may want light while the laptop is dark). */
function DisplaySection() {
  const [theme, setTheme] = useState<ThemeChoice>(loadTheme);
  const choose = (t: ThemeChoice) => {
    setTheme(t);
    saveTheme(t);
  };
  const OPTS: [ThemeChoice, string][] = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
  return (
    <section id="set-display" className="card">
      <div className="setting-row">
        <div>
          <h3>Appearance</h3>
          <p className="muted small">Light is easiest to read outdoors in bright sun. Kept for this browser only.</p>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Colour theme">
          {OPTS.map(([v, label]) => (
            <button key={v} role="radio" aria-checked={theme === v} className={theme === v ? 'active' : ''} onClick={() => choose(v)}>{label}</button>
          ))}
        </div>
      </div>
    </section>
  );
}

const photoCount = (n: number) => `${n} sky photo${n === 1 ? '' : 's'}`;

function DataSection() {
  const { garden, update, server } = useGarden();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'good' | 'warning' | 'critical'; text: string } | null>(null);

  const download = (parts: string[], suffix: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(parts, { type: 'application/json' }));
    a.download = `jardin-${garden.site.name.replace(/\W+/g, '-').toLowerCase()}${suffix}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const exportJson = () => download([JSON.stringify(exportableGarden(garden), null, 2)], '');

  const exportFull = async () => {
    setMsg(null);
    setBusy('Gathering the garden…');
    try {
      const { parts, photos, missing } = await buildFullBackup(garden, api.photoBase64, (n, of) => setBusy(`Reading sky photo ${n} of ${of}…`));
      download(parts, '-full');
      setMsg(missing.length
        ? { tone: 'warning', text: `Downloaded with ${photoCount(photos)}. ${photoCount(missing.length)} couldn’t be found on the server and ${missing.length === 1 ? 'isn’t' : 'aren’t'} in the file.` }
        : { tone: 'good', text: `Downloaded the garden with ${photoCount(photos)}.` });
    } catch (e: any) {
      setMsg({ tone: 'critical', text: `No backup was made. ${e.message}` });
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (f: File) => {
    setMsg(null);
    setBusy('Reading the file…');
    try {
      if (f.size > MAX_BACKUP_FILE_BYTES) throw new Error('That file is too large to be a Jardin backup.');
      const backup = parseBackup(await f.text());
      // A garden that can't be brought up to date fails here, before anything is uploaded.
      migrateGarden(keepNotify(backup.garden, garden));
      const beds = backup.garden.beds.length;
      const notes = [
        server && backup.photos.length ? `${photoCount(backup.photos.length)} will be uploaded.` : '',
        !server && backup.photos.length ? `${photoCount(backup.photos.length)} can’t be restored without the Jardin server.` : '',
        backup.missing.length ? `The file doesn’t contain ${photoCount(backup.missing.length)} the garden refers to; ${backup.missing.length === 1 ? 'it shows' : 'they show'} only if this server still has ${backup.missing.length === 1 ? 'it' : 'them'}.` : '',
      ].filter(Boolean).join(' ');
      if (!confirm(`Replace the current garden with “${backup.garden.site.name ?? 'imported garden'}” (${beds} bed${beds === 1 ? '' : 's'})? You can undo this.${notes ? `\n\n${notes}` : ''}`)) return;
      if (server) await uploadPhotos(backup.photos, api.putPhoto, (n, of) => setBusy(`Uploading sky photo ${n} of ${of}…`));
      update((g) => migrateGarden(keepNotify(backup.garden, g)));
      setMsg({ tone: 'good', text: 'Restored.' });
    } catch (e: any) {
      setMsg({ tone: 'critical', text: e.message });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section id="set-data" className="card">
      <h3>Backups &amp; data</h3>
      <p className="muted small">{server ? 'Saved on the Jardin server (data/garden.json), so every device on your network sees the same garden.' : 'Saved in this browser only. Run the server to share it across devices.'}</p>
      <div className="row gap wrap">
        {server && <button onClick={exportFull} disabled={!!busy}>Download a full backup</button>}
        <button onClick={exportJson} disabled={!!busy}>{server ? 'Download garden only (JSON)' : 'Download a backup (JSON)'}</button>
        <button onClick={() => fileRef.current?.click()} disabled={!!busy}>Restore from a backup…</button>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importFile(f); }} />
      </div>
      {busy && <p className="muted small" role="status">{busy}</p>}
      {msg && <Status tone={msg.tone}>{msg.text}</Status>}
      <p className="muted small">{server ? 'A full backup is one file with the garden and its sky photos. ' : ''}Backup files leave out your Home Assistant and notification settings, so set those up again on a new install.</p>
      {server && <Backups />}
      <div className="danger-zone">
        <div>
          <b>Start over with the sample garden</b>
          <p className="muted small">Replaces your lot, beds, plans and journal. Download a backup first.</p>
        </div>
        <button className="danger" onClick={() => confirm('Replace everything with the sample garden? Your current garden will be lost unless you downloaded a backup.') && update(() => sampleGarden())}>Reset…</button>
      </div>
    </section>
  );
}

function HaSection() {
  const { server } = useGarden();
  const [status, setStatus] = useState<HaStatus | null>(null);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (server) api.haStatus().then((s) => { setStatus(s); setUrl(s.url ?? ''); }, () => setStatus({ mode: 'manual', ok: false, error: 'The Jardin server didn’t answer' }));
  }, [server]);

  const card = haCardStatus(server, status);
  if (!server) {
    return (
      <StatusCard id="set-ha" title="Home Assistant" status={card}>
        <Status tone="warning">The Home Assistant connection runs on the Jardin server. Start it with <code>npm start</code>, or install the Home Assistant add-on.</Status>
      </StatusCard>
    );
  }
  const save = async () => {
    setBusy(true);
    try {
      setStatus(await api.haConfig(url, token));
      setToken('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <StatusCard id="set-ha" title="Home Assistant" status={card}>
      {status && (
        <p>
          {status.mode === 'demo' && <Status tone="info">Demo mode — eight simulated soil sensors (#1–#8) and valves (switch.demo_bed_N_valve)</Status>}
          {status.mode === 'addon' && <Status tone={status.ok ? 'good' : 'critical'}>Running as an add-on {status.ok ? `· HA ${status.version}` : `· ${status.error}`}</Status>}
          {status.mode === 'manual' && <Status tone={status.ok ? 'good' : 'critical'}>{status.ok ? `Connected to ${status.url} · HA ${status.version}` : status.error}</Status>}
        </p>
      )}
      {status?.mode !== 'addon' && (
        <>
          <div className="grid2 stack-phone">
            <Field label="Home Assistant URL"><input value={url} placeholder="http://homeassistant.local:8123" onChange={(e) => setUrl(e.target.value)} /></Field>
            <Field label="Long-lived access token" hint="Profile → Security → Long-lived access tokens. Stored only on the Jardin server."><input type="password" value={token} placeholder={status?.mode === 'manual' ? '•••••• (saved)' : ''} onChange={(e) => setToken(e.target.value)} autoComplete="off" /></Field>
          </div>
          <button className="primary" onClick={save} disabled={busy || !url}>Save & test</button>
        </>
      )}
      <p className="muted small">Valves can be any <code>switch.*</code>, <code>valve.*</code> or <code>input_boolean.*</code>. Jardin always turns valves off at the end of a run, and again after a restart if a run was interrupted. As a second safety net, add an HA automation that turns each valve off after its max run time.</p>
    </StatusCard>
  );
}

/** Whether Auto-fill can ask Claude: the `claude` program on the server's computer, signed in with the gardener's own account. */
function ClaudeSection() {
  const { server } = useGarden();
  const [status, setStatus] = useState<ClaudeStatusInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = (refresh: boolean) => {
    setBusy(true);
    setErr(null);
    api.claudeStatus(refresh).then(setStatus, (e) => setErr(e?.message ?? 'Couldn’t check')).finally(() => setBusy(false));
  };
  useEffect(() => {
    if (server) check(false);
  }, [server]);

  return (
    <StatusCard id="set-claude" title="Claude" status={claudeCardStatus(server, status, err)}>
      <p className="muted small">
        On the Beds page, <b>Auto-fill</b> can ask Claude how many of each crop is worth growing for your household and what else would suit the
        empty squares. Jardin runs the <b>Claude Code</b> program on the computer that runs the Jardin server, signed in with your own Claude account,
        so it keeps no key or password of its own. Only garden facts are sent (bed sizes, sun hours, frost dates, crop names), never your address,
        coordinates or bed names. Without Claude, Auto-fill still works with rough built-in amounts.
      </p>
      {!server ? (
        <Status tone="info">Claude is reached through the Jardin server; this page is running without it.</Status>
      ) : err ? (
        <Status tone="critical">{err}</Status>
      ) : !status ? (
        <p className="muted small">Checking…</p>
      ) : status.available ? (
        <p><Status tone="good">{status.message}</Status> <span className="muted small">Model: {status.model}</span></p>
      ) : (
        <>
          <p><Status tone="warning">{status.message}</Status></p>
          {status.reason === 'not-installed' && <p className="small">Install Claude Code on that computer, run <code>claude</code> once, and sign in with your Claude account.</p>}
          {status.reason === 'not-signed-in' && <p className="small">In a terminal on that computer, run <code>claude</code> and sign in with your Claude account (the <code>/login</code> command).</p>}
        </>
      )}
      {server && <button onClick={() => check(true)} disabled={busy}>{busy ? 'Checking…' : 'Check again'}</button>}
      <details className="sub-details">
        <summary className="small">Details</summary>
        <ul className="small">
          <li>Each plan is one short request (about 10–20 seconds) and counts toward your Claude plan’s usage like any other message.</li>
          <li>Claude runs with no tools and none of your own Claude Code settings, so it can only answer the question it is asked. Its answer is checked before use: only crops in Jardin’s catalogue, with sane amounts.</li>
          <li>An <code>ANTHROPIC_API_KEY</code> in the server’s environment is ignored, so planning always uses your subscription. Set <code>JARDIN_CLAUDE_USE_API_KEY=1</code> to allow it (billed per use).</li>
          <li><code>JARDIN_CLAUDE_MODEL</code> chooses the model (default <code>sonnet</code>); <code>JARDIN_CLAUDE_BIN</code> points at the program if it isn’t on the server’s PATH.</li>
          <li>The Home Assistant add-on and the Docker image don’t include Claude Code yet, so there Auto-fill uses the built-in amounts.</li>
        </ul>
      </details>
    </StatusCard>
  );
}

function NotifySection() {
  const { garden, update, server } = useGarden();
  const n = garden.notify;
  const set = (patch: Partial<typeof n>) => update((g) => ({ ...g, notify: { ...g.notify, ...patch } }));
  const [status, setStatus] = useState<Awaited<ReturnType<typeof api.notifyStatus>> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (server) api.notifyStatus().then(setStatus, () => {});
  }, [server]);
  if (!server) return null;
  const extrasOn = [n.appUrl && 'links on', n.publishSensors && 'sensors published'].filter(Boolean);
  return (
    <StatusCard id="set-notify" title="Notifications" status={notifyCardStatus(n, status)}>
      <div className="setting-row">
        <span>Send notifications with</span>
        <div className="segmented" role="radiogroup" aria-label="Send notifications with">
          <button role="radio" aria-checked={(n.via ?? 'ha') === 'ha'} className={(n.via ?? 'ha') === 'ha' ? 'active' : ''} onClick={() => set({ via: 'ha' })}>Home Assistant</button>
          <button role="radio" aria-checked={n.via === 'pushover'} className={n.via === 'pushover' ? 'active' : ''} onClick={() => set({ via: 'pushover' })}>Pushover</button>
        </div>
      </div>
      <div className="grid3">
        {n.via === 'pushover' ? (
          <PushoverFields />
        ) : (
          <Field label="Notify service" hint="e.g. notify.mobile_app_your_phone. Leave empty for a persistent notification in the HA UI.">
            <input value={n.service ?? ''} placeholder="notify.mobile_app_…" onChange={(e) => set({ service: e.target.value || undefined })} />
          </Field>
        )}
        <Field label="Daily digest at"><NumberInput value={n.digestHour} min={0} max={23} suffix=":00" onChange={(v) => set({ digestHour: Math.round(v) })} /></Field>
      </div>
      <label className="row gap"><input type="checkbox" checked={n.dailyDigest} onChange={(e) => set({ dailyDigest: e.target.checked })} /> Morning digest of today’s garden to-dos</label>
      <label className="row gap"><input type="checkbox" checked={n.frostAlerts} onChange={(e) => set({ frostAlerts: e.target.checked })} /> Afternoon frost alert when tender crops are at risk tonight</label>
      {/* Set once and forgotten: tucked away, with what's on named in the summary so nothing hides silently. */}
      <details className="sub-details">
        <summary className="small">More options{extrasOn.length ? ` · ${extrasOn.join(', ')}` : ''}</summary>
        <AppUrlField value={n.appUrl} onChange={(appUrl) => set({ appUrl })} />
        <label className="row gap check-row"><input type="checkbox" checked={n.publishSensors} onChange={(e) => set({ publishSensors: e.target.checked })} /> <span>Publish <code>sensor.jardin_&lt;bed&gt;_soil_water</code> and <code>sensor.jardin_todo_today</code> to Home Assistant (for dashboards & automations)</span></label>
      </details>
      <div className="row gap wrap">
        <button onClick={async () => { try { const d = await api.notifyTest(); setMsg(`Sent: ${d.title}`); setStatus(await api.notifyStatus()); } catch (e: any) { setMsg(e.message); } }}>Send digest now</button>
        {msg && <span className="small">{msg}</span>}
      </div>
      {status && (
        <p className="muted small">
          {status.mode === 'demo' ? 'Demo mode: notifications are logged on the server instead of sent. ' : ''}
          {status.lastDigest ? `Last digest ${status.lastDigest}. ` : ''}{status.lastPublish ? `Sensors published ${new Date(status.lastPublish).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. ` : ''}
          {status.lastError ? `Last error: ${status.lastError}` : ''}
        </p>
      )}
      {status?.sent.length ? (
        <details>
          <summary className="small">Recent notifications</summary>
          <ul className="journal-mini">{[...status.sent].reverse().map((x, i) => <li key={i}><b>{x.title}</b><pre className="small pre">{x.message}</pre>{x.url && <div className="small muted">Opens {x.url}</div>}</li>)}</ul>
        </details>
      ) : null}
    </StatusCard>
  );
}

/** Where your phone reaches Jardin: notifications link to it, so a tap opens the right page. */
function AppUrlField({ value, onChange }: { value?: string; onChange: (v: string | undefined) => void }) {
  const here = `${window.location.origin}${window.location.pathname}`;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const typed = (value ?? '').trim();
  const { garden } = useGarden();
  const sample = appLink(typed, { tab: 'water', bed: garden.beds[0]?.id });
  return (
    <Field label="Address for links in notifications" hint="Where your phone reaches Jardin, e.g. http://garden.local:8787. A notification about one thing then opens that page (a watering alert opens Water). Leave empty for no links.">
      <span className="row gap wrap">
        <input className="grow" value={value ?? ''} placeholder="http://garden.local:8787" inputMode="url" onChange={(e) => onChange(e.target.value || undefined)} />
        {!local && typed !== here && <button className="small" onClick={() => onChange(here)}>Use this address</button>}
      </span>
      {typed && !sample && <Status tone="warning">Start with http:// or https://</Status>}
      {typed && sample && <span className="muted small">Example link: {sample}</span>}
      {local && !typed && <span className="muted small">You opened Jardin as “{window.location.host}”, which your phone can’t reach. Open it from your phone (or by this computer’s network name) and use “Use this address” there.</span>}
    </Field>
  );
}
function PushoverFields() {
  const [st, setSt] = useState<PushoverStatus | null>(null);
  const [token, setToken] = useState('');
  const [user, setUser] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.pushover().then(setSt, (e) => setErr(e.message));
  }, []);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      setSt(await api.pushoverSave({ token, user }));
      setToken('');
      setUser('');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="span-all pushover">
      <div className="grid2">
        <Field label="Pushover app token" hint="pushover.net → Your Applications → create one for Jardin.">
          <input type="password" value={token} autoComplete="off" placeholder={st?.hasToken ? '•••••• (saved)' : ''} onChange={(e) => setToken(e.target.value)} />
        </Field>
        <Field label="Your user key" hint="Shown at the top of your pushover.net dashboard.">
          <input type="password" value={user} autoComplete="off" placeholder={st?.hasUser ? '•••••• (saved)' : ''} onChange={(e) => setUser(e.target.value)} />
        </Field>
      </div>
      <div className="row gap wrap">
        <button onClick={save} disabled={busy || (!token && !user)}>Save keys</button>
        {st && <Status tone={st.configured ? 'good' : 'info'}>{st.configured ? 'Pushover keys saved on the Jardin server' : 'Not set up yet'}</Status>}
        {err && <Status tone="critical">{err}</Status>}
      </div>
    </div>
  );
}

/** Server-side snapshots of garden.json (taken before the first save each day and before big deletions). */
function Backups() {
  const { update } = useGarden();
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => api.backups().then((l) => { setList(l); setErr(null); }, (e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);
  const restore = async (b: BackupInfo) => {
    if (!confirm(`Restore the garden as it was ${when(b.at)}? It replaces the current garden — you can undo it straight after (Ctrl+Z).`)) return;
    setBusy(b.name);
    setErr(null);
    try {
      const g = await api.backup(b.name);
      if (g?.version !== 1 || !g.site || !Array.isArray(g.beds)) throw new Error('That backup is not a valid garden file');
      update(() => migrateGarden(g));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(null);
    }
  };
  const why = { daily: 'start of the day', 'big-change': 'before a big change', overwrite: 'before another device’s save was overwritten' } as const;
  return (
    <details className="sub-details backups" onToggle={(e) => e.currentTarget.open && load()}>
      <summary className="small">Automatic backups on the server {list ? `(${list.length})` : ''}</summary>
      <p className="muted small">A copy of the garden is kept before the first change each day, and before any change that deletes a bed, a building or tree, the lot outline, or lots of plantings or journal entries. The newest 20 are kept in <code>data/backups</code>.</p>
      {err && <Status tone="critical">{err}</Status>}
      {list && !list.length && <p className="muted small">No backups yet — the first one is made with the next change.</p>}
      {list && list.length > 0 && (
        <ul className="backup-list">
          {list.map((b) => (
            <li key={b.name}>
              <span className="grow">{when(b.at)} <span className="muted small">· {why[b.reason] ?? b.reason} · {(b.bytes / 1024).toFixed(0)} KB</span></span>
              <button className="small" disabled={busy === b.name} onClick={() => restore(b)}>{busy === b.name ? 'Restoring…' : 'Restore'}</button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
