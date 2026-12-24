// Linked Home Assistant sensors: polling their values, the Today card, and the Settings manager.
import { useEffect, useState } from 'react';
import type { Garden, LinkedSensor } from '../core/model/types.ts';
import { DEFAULT_PROBE_DRY_BELOW, agoWords, freshValues, groupSensorEntities, isDry, probeDryBelow, sensorEntityIds, sensorProblem, setDryBelow, setProbeDryBelow, type EntityReading, type SensorProblem } from '../core/water/sensors.ts';
import { discoverSoilProbes, plantingProbeIds, probeHolders, type SoilProbe } from '../core/water/soilprobes.ts';
import { useGarden } from './state/garden.tsx';
import { api, type HaEntityLite } from './api.ts';
import { NumberInput, Status } from './components/Field.tsx';
import { StatusCard } from './components/StatusCard.tsx';
import { sensorsCardStatus } from './settingsStatus.ts';

export type SensorReading = EntityReading;

/** Current values of every entity the garden's linked sensors use; refreshed every 5 minutes. */
export function useSensorValues(): { values: Record<string, SensorReading>; probes: SoilProbe[]; error: string | null; loaded: boolean } {
  const { garden, server } = useGarden();
  // Linked sensors, plus the probes sitting in plantings (their readings feed the planting alerts).
  const ids = [...new Set([...sensorEntityIds(garden.sensors), ...plantingProbeIds(garden)])].join(',');
  const [probes, setProbes] = useState<SoilProbe[]>([]);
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
          setProbes(discoverSoilProbes(es));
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
  return { values, probes, error, loaded };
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

export interface SensorDisplay {
  sensor: LinkedSensor;
  dry: boolean;
  moistureText?: string;
  moistureStale: boolean;
  tempText?: string;
  tempStale: boolean;
  humidityText?: string;
  humidityStale: boolean;
  problems: { id: string; label: string; text: string; kind: SensorProblem['kind'] }[];
}

/** Compute formatted readings & stale/offline warnings for one linked sensor. */
export function describeLinkedSensor(
  garden: Garden,
  s: LinkedSensor,
  values: Record<string, SensorReading>,
  judge: boolean,
  now = Date.now(),
): SensorDisplay {
  const holders = probeHolders(garden);
  const m = s.moisture ? values[s.moisture] : undefined;
  const rawProblems = judge
    ? KINDS.flatMap(([k, label]) => {
        const id = s[k];
        const p = id ? sensorProblem(values[id], now) : null;
        return id && p ? [{ id, label, p }] : [];
      })
    : [];
  const bad = (id?: string) => rawProblems.some((x) => x.id === id && x.p.kind !== 'stale');
  const stale = (id?: string) => rawProblems.some((x) => x.id === id && x.p.kind === 'stale');
  const level = s.moisture ? (holders.get(s.moisture)?.live ? probeDryBelow(garden, s.moisture) : setDryBelow(garden, s.moisture)) : undefined;
  const dry = !bad(s.moisture) && !stale(s.moisture) && m?.value != null && level != null && isDry(m.value, level);
  return {
    sensor: s,
    dry,
    moistureText: s.moisture && !bad(s.moisture) ? fmt(m) : undefined,
    moistureStale: stale(s.moisture),
    tempText: s.temperature && !bad(s.temperature) ? fmt(values[s.temperature]) : undefined,
    tempStale: stale(s.temperature),
    humidityText: s.humidity && !bad(s.humidity) ? `${fmt(values[s.humidity])} RH` : undefined,
    humidityStale: stale(s.humidity),
    problems: rawProblems.map((x) => ({ id: x.id, label: x.label, kind: x.p.kind, text: problemText(x.label, x.p, now) })),
  };
}

/** Today: one compact row per linked device. */
export function SensorCard({ values, error, loaded }: { values: Record<string, SensorReading>; error: string | null; loaded: boolean }) {
  const { garden, setTab } = useGarden();
  const sensors = garden.sensors ?? [];
  if (!sensors.length) return null;
  const soil = sensors.filter((s) => s.moisture);
  const air = sensors.filter((s) => !s.moisture);
  const now = Date.now();
  const holders = probeHolders(garden);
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
    // The same level the alerts use: the one set, or the default while the probe is in a planting.
    const level = s.moisture ? (holders.get(s.moisture)?.live ? probeDryBelow(garden, s.moisture) : setDryBelow(garden, s.moisture)) : undefined;
    const dry = !bad(s.moisture) && !stale(s.moisture) && m?.value != null && level != null && isDry(m.value, level);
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

/** The one "dry below" level of a soil-moisture entity; empty = not set, 0 = alerts off. */
function DryBelowField({ entityId, name, placeholder }: { entityId: string; name: string; placeholder: string }) {
  const { garden, update } = useGarden();
  const level = setDryBelow(garden, entityId);
  const set = (v: number | undefined) => update((g) => setProbeDryBelow(g, entityId, v));
  return (
    <label className="row gap small ln-dry">Dry below
      <NumberInput value={level ?? NaN} placeholder={placeholder} min={0} max={100} suffix="%" label={`Dry below, percent — ${name} (0 turns alerts off)`} onChange={set} onClear={() => set(undefined)} />
      {level === 0 && <span className="muted">alerts off</span>}
    </label>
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
  const holders = probeHolders(garden);
  const candidates = all ? groupSensorEntities(all).filter((c) => ![c.temperature, c.humidity, c.moisture].some((e) => e && used.has(e))) : [];
  const val = (id?: string) => {
    const e = id && all?.find((x) => x.id === id);
    return e ? `${e.state}${e.unit === '%' ? '%' : e.unit ? ` ${e.unit}` : ''}` : '';
  };
  return (
    <StatusCard id="set-sensors" title="Linked sensors" status={sensorsCardStatus(sensors.length, err, all != null)}>
      <p className="muted small">Temperature, humidity and soil-moisture sensors from Home Assistant, shown on Today. Set a “dry below” level on a soil sensor to get a watering reminder in the digest; 0 turns its alerts off.</p>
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
                <DryBelowField entityId={s.moisture} name={s.name} placeholder={holders.has(s.moisture) ? String(DEFAULT_PROBE_DRY_BELOW) : 'off'} />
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

// ---------- soil probes (#1, #2, …) ----------

/** Every soil probe in Home Assistant, numbered; refreshed every minute while the page that asks is open. */
export function useSoilProbes(): { probes: SoilProbe[]; error: string | null; loaded: boolean } {
  const { server } = useGarden();
  const [probes, setProbes] = useState<SoilProbe[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!server) return;
    let alive = true;
    const load = () =>
      api.entities().then(
        (es) => {
          if (!alive) return;
          setProbes(discoverSoilProbes(es));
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
    const t = setInterval(load, 60000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [server]);
  return { probes, error, loaded };
}

/** How a probe reads right now: a live percentage (dry or not), gone quiet, offline, or not in Home Assistant. */
export interface ProbeState {
  kind: 'ok' | 'dry' | 'stale' | 'offline' | 'missing';
  /** "42%" for a live reading. */
  pct?: string;
  /** "last reading 9 hours ago" / "offline since 2:10 pm" / "not found in Home Assistant" */
  note?: string;
  /** Shown beside the #number: "42%", "old", "offline". */
  short: string;
}

export function probeState(garden: Parameters<typeof probeDryBelow>[0], entityId: string, probe: SoilProbe | undefined, now = Date.now()): ProbeState {
  if (!probe) return { kind: 'missing', short: '?', note: 'not found in Home Assistant' };
  const p = sensorProblem(probe.reading, now);
  if (p?.kind === 'unavailable') return { kind: 'offline', short: 'offline', note: p.since ? `offline since ${whenText(p.since, now)}` : 'offline' };
  if (p?.kind === 'stale') return { kind: 'stale', short: 'old', note: `last reading ${agoWords(p.hours)} ago (${whenText(p.since, now)})` };
  const v = probe.reading.value!;
  const pct = `${Math.round(v)}%`;
  const level = probeDryBelow(garden, entityId);
  const dry = isDry(v, level);
  return { kind: dry ? 'dry' : 'ok', pct, short: pct, note: dry ? `dry, below ${level}%` : undefined };
}

/** Settings: the numbered probes and which planting each one is in. */
export function SoilProbesSection() {
  const { garden, server, openBedsAtPlanting } = useGarden();
  const { probes, error, loaded } = useSoilProbes();
  if (!server) return null;
  const holders = probeHolders(garden);
  const now = Date.now();
  const used = probes.filter((p) => holders.has(p.id)).length;
  const missing = [...holders.keys()].filter((id) => loaded && !error && !probes.some((p) => p.id === id));
  const status = error
    ? { text: 'can’t read Home Assistant', attention: true, tone: 'critical' as const }
    : !loaded
      ? { text: 'checking…', attention: null, tone: 'info' as const }
      : probes.length
        ? { text: `${probes.length} found · ${used} in plantings`, attention: false, tone: 'good' as const }
        : { text: 'none found', attention: true, tone: 'info' as const };
  return (
    <StatusCard id="set-soil-probes" title="Soil sensors" status={status}>
      <p className="muted small">Every soil-moisture sensor Home Assistant has, numbered. Put one in a planting from the Beds page (open a square → Soil sensor). A planting gets a watering reminder when its sensor reads below the “dry below” level: {DEFAULT_PROBE_DRY_BELOW}% unless you change it, and 0 turns that sensor’s alerts off.</p>
      {error && <Status tone="warning">{error}</Status>}
      {probes.length > 0 && (
        <ul className="linked-list probe-list" aria-label="Soil sensors">
          {probes.map((p) => {
            const h = holders.get(p.id);
            const st = probeState(garden, p.id, p, now);
            return (
              <li key={p.id} data-probe={p.label}>
                <b className="probe-num tabular">{p.label}</b>
                <span className="grow">{p.name}<span className="muted small block">{p.id}</span></span>
                <span className={`probe-val tabular ${st.kind}`}>{st.kind === 'ok' || st.kind === 'dry' ? st.pct : st.short}{st.kind !== 'ok' && st.note ? <span className="muted small block">{st.note}</span> : null}</span>
                <span className="probe-where small">
                  {h ? (
                    <>→ <button className="link small" onClick={() => openBedsAtPlanting(h.bedId, h.plantingId, garden.beds.find((b) => b.id === h.bedId)?.plantings.find((x) => x.id === h.plantingId)?.season ?? new Date().getFullYear())}>{h.text}</button>{h.live ? '' : <span className="muted"> ({h.pulled ? 'pulled' : 'not planted yet'})</span>}</>
                  ) : (
                    <span className="muted">→ Unassigned</span>
                  )}
                </span>
                <DryBelowField entityId={p.id} name={`sensor ${p.label}`} placeholder={String(DEFAULT_PROBE_DRY_BELOW)} />
              </li>
            );
          })}
        </ul>
      )}
      {missing.length > 0 && (
        <Status tone="warning">{missing.length === 1 ? 'A planting uses' : `${missing.length} plantings use`} a sensor Home Assistant no longer lists: {missing.map((id) => `${id} (${holders.get(id)!.text})`).join(', ')}</Status>
      )}
      {loaded && !error && !probes.length && <p className="muted small">No soil-moisture sensors found in Home Assistant.</p>}
    </StatusCard>
  );
}
