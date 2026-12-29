// The Home Assistant connection.
import { useEffect, useState } from 'react';
import { useGarden } from '../../state/garden.tsx';
import { api, type HaStatus } from '../../api.ts';
import { StatusCard } from '../../components/StatusCard.tsx';
import { Field, Status } from '../../components/Field.tsx';
import { haCardStatus } from '../../settingsStatus.ts';

export function HaSection() {
  const { server } = useGarden();
  const [status, setStatus] = useState<HaStatus | null>(null);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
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
    setSaveErr(null);
    try {
      setStatus(await api.haConfig(url, token));
      setToken('');
    } catch (e: any) {
      setSaveErr(e.message);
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
          <button className="primary small" onClick={save} disabled={busy || !url}>Save &amp; test</button>
          {saveErr && <Status tone="critical">{saveErr}</Status>}
        </>
      )}
      <p className="muted small">Valves can be any <code>switch.*</code>, <code>valve.*</code> or <code>input_boolean.*</code>. Jardin turns valves off after every run and on restart; add an HA max-run automation as a second safety net.</p>
    </StatusCard>
  );
}
