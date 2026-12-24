// What Jardin tells you, when, and through what.
import { useEffect, useState } from 'react';
import { useGarden } from '../../state/garden.tsx';
import { api, type PushoverStatus } from '../../api.ts';
import { StatusCard } from '../../components/StatusCard.tsx';
import { Field, NumberInput, Status } from '../../components/Field.tsx';
import { appLink } from '../../../core/model/links.ts';
import { notifyCardStatus } from '../../settingsStatus.ts';

export function NotifySection() {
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
        <div className="segmented small" role="radiogroup" aria-label="Send notifications with">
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
      <details className="sub-details">
        <summary className="small">More options{extrasOn.length ? ` · ${extrasOn.join(', ')}` : ''}</summary>
        <AppUrlField value={n.appUrl} onChange={(appUrl) => set({ appUrl })} />
        <label className="row gap check-row"><input type="checkbox" checked={n.publishSensors} onChange={(e) => set({ publishSensors: e.target.checked })} /> <span>Publish <code>sensor.jardin_&lt;bed&gt;_soil_water</code> and <code>sensor.jardin_todo_today</code> to Home Assistant (for dashboards &amp; automations)</span></label>
      </details>
      <div className="row gap wrap">
        <button className="small" onClick={async () => { try { const d = await api.notifyTest(); setMsg(`Sent: ${d.title}`); setStatus(await api.notifyStatus()); } catch (e: any) { setMsg(e.message); } }}>Send digest now</button>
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
        <details className="sub-details">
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
    <Field label="Address for links in notifications" hint="Where your phone reaches Jardin, e.g. http://garden.example:8787. A notification about one thing then opens that page (a watering alert opens Water). Leave empty for no links.">
      <span className="row gap wrap">
        <input className="grow" value={value ?? ''} placeholder="http://garden.example:8787" inputMode="url" onChange={(e) => onChange(e.target.value || undefined)} />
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
        <button className="small" onClick={save} disabled={busy || (!token && !user)}>Save keys</button>
        {st && <Status tone={st.configured ? 'good' : 'info'}>{st.configured ? 'Pushover keys saved on the Jardin server' : 'Not set up yet'}</Status>}
        {err && <Status tone="critical">{err}</Status>}
      </div>
    </div>
  );
}
