// Linked Home Assistant sensors: polling their values, the Today card, and the Settings manager.
import { useEffect, useState } from 'react';
import type { LinkedSensor } from '../core/types.ts';
import { agoWords, freshValues, groupSensorEntities, sensorEntityIds, sensorProblem, type EntityReading, type SensorProblem } from '../core/sensors.ts';
import { useGarden } from './store.tsx';
import { api, type HaEntityLite } from './api.ts';
import { NumberInput, Status } from './components/Field.tsx';
import { StatusCard } from './components/StatusCard.tsx';
import { sensorsCardStatus } from './settingsStatus.ts';

export type SensorReading = EntityReading;

/** Current values of every entity the garden's linked sensors use; refreshed every 5 minutes. */
export function useSensorValues(): { values: Record<string, SensorReading>; error: string | null; loaded: boolean } {
  const { garden, server } = useGarden();
  const ids = sensorEntityIds(garden.sensors).join(',');
  const [values, setValues] = useState<Record<string, SensorReading>>({});
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!server || !ids) return;
    let alive = true;
    const want = new Set(ids.split(','));
    const load = () =>
      api.entities().then(
        (es) => {
          if (!alive) return;
          const v: Record<string, SensorReading> = {};
          for (const e of es)
            if (want.has(e.id)) v[e.id] = { value: Number.isFinite(parseFloat(e.state)) ? parseFloat(e.state) : null, unit: e.unit, reportedAt: e.reportedAt, changedAt: e.changedAt };
          setValues(v);
          setError(null);
          setLoaded(true);
        },
        (e) => {
          if (!alive) return;
          setError(e.message);
          setLoaded(true);
        },
      );
    load();
    const t = setInterval(load, 5 * 60000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [server, ids]);
  return { values, error, loaded };
}

/** The numbers to act on (alerts, the agenda): a reading that has gone stale counts as none. */
export const plainValues = (v: Record<string, SensorReading>) => freshValues(v, Date.now());

/** "2:10 pm" today, "Mon 2:10 pm" this week, "Nov 3, 2:10 pm" before that. */
function whenText(iso: string | undefined, now = Date.now()): string {
  const t = Date.parse(iso ?? '');
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = (new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000;
  if (days <= 0) return time;
  if (days < 6) return `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

/** What to tell the user about one entity's trouble ("No reading since 2:10 pm"). */
export function problemText(label: string, p: SensorProblem, now = Date.now()): string {
  if (p.kind === 'missing') return `${label}: not found in Home Assistant`;
  if (p.kind === 'unavailable') return p.since ? `${label}: no reading since ${whenText(p.since, now)}` : `${label}: no reading`;
  return `${label}: last reading ${agoWords(p.hours)} ago (${whenText(p.since, now)})`;
}

const fmt = (r: SensorReading | undefined, digits = 0) => (r?.value == null ? '—' : `${r.value.toFixed(digits)}${r.unit === '%' ? '%' : r.unit ? ` ${r.unit}` : ''}`);

const KINDS = [['moisture', 'Soil moisture'], ['temperature', 'Temperature'], ['humidity', 'Humidity']] as const;

/** Today: one compact row per linked device. */
export function SensorCard({ values, error, loaded }: { values: Record<string, SensorReading>; error: string | null; loaded: boolean }) {
  const { garden, setTab } = useGarden();
  const sensors = garden.sensors ?? [];
  if (!sensors.length) return null;
  const soil = sensors.filter((s) => s.moisture);
  const air = sensors.filter((s) => !s.moisture);
  const now = Date.now();
  // Only judge readings once Home Assistant has answered (otherwise everything would look "missing").
  const judge = loaded && !error;
  const noReadings = !!error && sensorEntityIds(sensors).every((id) => values[id]?.value == null);
  const row = (s: LinkedSensor) => {
    const m = s.moisture ? values[s.moisture] : undefined;
    const problems = judge
      ? KINDS.flatMap(([k, label]) => {
          const id = s[k];
          const p = id ? sensorProblem(values[id], now) : null;
          return id && p ? [{ id, label, p }] : [];
        })
      : [];
    const bad = (id?: string) => problems.some((x) => x.id === id && x.p.kind !== 'stale');
    const stale = (id?: string) => problems.some((x) => x.id === id && x.p.kind === 'stale');
    // A stale or missing reading is not a live one: don't show it as news, and don't call the soil dry from it.
    const dry = !bad(s.moisture) && !stale(s.moisture) && m?.value != null && s.dryBelow != null && m.value < s.dryBelow;
    const val = (id: string | undefined, text: string) => (bad(id) ? null : <span className={stale(id) ? 'sn-stale' : undefined}>{text}</span>);
    return (
      <li key={s.id} className={dry ? 'dry' : ''}>
        <span className="sn-name">{s.name}</span>
        <span className="sn-vals tabular">
          {s.moisture && val(s.moisture, `💧 ${fmt(m)}`)}
          {s.temperature && val(s.temperature, fmt(values[s.temperature]))}
          {s.humidity && val(s.humidity, `${fmt(values[s.humidity])} RH`)}
        </span>
        {problems.length > 0 && (
          <span className="sn-problem small">
            {problems.map((x) => <span key={x.id} className="block">{problemText(x.label, x.p, now)}</span>)}
            <button className="link small" onClick={() => setTab('settings')}>Check in Settings</button>
          </span>
        )}
      </li>
    );
  };
  return (
    <section className="card sensor-card">
      <div className="card-head">
        <h3>Sensors</h3>
        <button className="link small" onClick={() => setTab('settings')}>Manage</button>
      </div>
      {error && <Status tone="warning">Couldn’t read Home Assistant: {error}</Status>}
      {!loaded && <p className="muted small">Reading Home Assistant…</p>}
      {noReadings ? (
        // Home Assistant is unreachable and nothing has come in: a list of "— —" rows only repeats that.
        <p className="muted small">{sensors.length} linked sensor{sensors.length > 1 ? 's' : ''} will show here once Home Assistant answers.</p>
      ) : (
        <>
          {soil.length > 0 && <><h4 className="sn-group">Soil</h4><ul className="sensor-list">{soil.map(row)}</ul></>}
          {air.length > 0 && <><h4 className="sn-group">Air</h4><ul className="sensor-list">{air.map(row)}</ul></>}
        </>
      )}
    </section>
  );
}

/** Settings: linked devices (rename, dry alert, remove) and a picker for the rest. */
export function SensorsSection() {
  const { garden, update, server } = useGarden();
  const sensors = garden.sensors ?? [];
  const [all, setAll] = useState<HaEntityLite[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (server) api.entities().then(setAll, (e) => setErr(e.message));
  }, [server]);
  if (!server) return null;
  const set = (list: LinkedSensor[]) => update((g) => ({ ...g, sensors: list }));
  const patch = (id: string, p: Partial<LinkedSensor>) => set(sensors.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const used = new Set(sensorEntityIds(sensors));
  const candidates = all ? groupSensorEntities(all).filter((c) => ![c.temperature, c.humidity, c.moisture].some((e) => e && used.has(e))) : [];
  const val = (id?: string) => {
    const e = id && all?.find((x) => x.id === id);
    return e ? `${e.state}${e.unit === '%' ? '%' : e.unit ? ` ${e.unit}` : ''}` : '';
  };
  return (
    <StatusCard id="set-sensors" title="Linked sensors" status={sensorsCardStatus(sensors.length, err, all != null)}>
      <p className="muted small">Temperature, humidity and soil-moisture sensors from Home Assistant, shown on Today. Set a “dry below” level on a soil sensor to get a watering reminder in the digest.</p>
      {err && <Status tone="warning">{err}</Status>}
      {sensors.length > 0 && (
        <ul className="linked-list">
          {sensors.map((s) => (
            <li key={s.id}>
              <input className="grow" value={s.name} aria-label="Sensor name" onChange={(e) => patch(s.id, { name: e.target.value })} />
              <span className="muted small ln-ents">
                {[s.moisture && `💧 ${val(s.moisture)}`, s.temperature && `🌡 ${val(s.temperature)}`, s.humidity && `${val(s.humidity)} RH`].filter(Boolean).join(' · ')}
              </span>
              {s.moisture && (
                <label className="row gap small ln-dry">Dry below
                  <NumberInput value={s.dryBelow ?? NaN} min={0} max={100} suffix="%" label={`Dry below, percent — ${s.name} (0 turns the alert off)`} onChange={(v) => patch(s.id, { dryBelow: v > 0 ? Math.round(v) : undefined })} />
                </label>
              )}
              <button className="link small" onClick={() => set(sensors.filter((x) => x.id !== s.id))} aria-label={`Unlink ${s.name}`}>Unlink</button>
            </li>
          ))}
        </ul>
      )}
      {candidates.length > 0 && (
        <details className="sub-details">
          <summary className="small">Link more sensors ({candidates.length} available)</summary>
          <ul className="linked-list">
            {candidates.map((c) => (
              <li key={c.id}>
                <span className="grow">{c.name}</span>
                <span className="muted small ln-ents">{[c.moisture && `💧 ${val(c.moisture)}`, c.temperature && `🌡 ${val(c.temperature)}`, c.humidity && `${val(c.humidity)} RH`].filter(Boolean).join(' · ')}</span>
                <button className="small" onClick={() => set([...sensors, c])}>Link</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {all && !sensors.length && !candidates.length && <p className="muted small">No temperature, humidity or soil-moisture sensors found in Home Assistant.</p>}
    </StatusCard>
  );
}
