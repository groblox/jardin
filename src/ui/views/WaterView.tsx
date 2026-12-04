import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Bed, BedIrrigation, IrrigationMode } from '../../core/types.ts';
import { useGarden } from '../store.tsx';
import { api, type HaEntityLite } from '../api.ts';
import { autoSummary, autoWateringBlocker, evaluateBed, gallonsForDepth } from '../../core/water.ts';
import { fmtDate, mmToIn } from '../../core/util.ts';
import { agoWords } from '../../core/sensors.ts';
import { Chart, Meter, Stat } from '../components/Chart.tsx';
import { Field, NumberInput, Status } from '../components/Field.tsx';
import { EmptyState, PageHeader } from '../components/Page.tsx';

/** A bed's soil-moisture reading, from the store's one poll of every bed sensor (null = none / not read / stale). */
function useReading(bed: Bed): number | null {
  const { readings } = useGarden();
  return bed.irrigation.moistureEntity ? (readings[bed.id] ?? null) : null;
}

export function WaterView() {
  const { garden, selectedBedId, setSelectedBedId, server, openSiteStep, setTab } = useGarden();
  const bed = garden.beds.find((b) => b.id === selectedBedId) ?? garden.beds[0];
  const [entities, setEntities] = useState<HaEntityLite[]>([]);
  useEffect(() => {
    if (server) api.entities().then(setEntities, () => setEntities([]));
  }, [server]);

  if (!bed) {
    return (
      <div className="view">
        <PageHeader title="Water" />
        <EmptyState icon="water" title="Watering starts with a bed"
          actions={<>
            <button className="primary" onClick={() => openSiteStep('beds')}>Add your first bed</button>
            <button onClick={() => setTab('settings')}>Connect Home Assistant</button>
          </>}>
          <p>For each bed, Jardin tracks how much water the root zone holds: rain and watering in, crop use out, from the forecast and the bed’s sun and soil. It tells you when to water and how long.</p>
          <p className="small">With Home Assistant connected, it can read a soil-moisture sensor and run a valve for you.</p>
        </EmptyState>
      </div>
    );
  }
  return (
    <div className="view water-view">
      <PageHeader title="Water" sub="Root-zone water from the forecast, each bed’s sun and soil, and any moisture sensor" />
      {!server && (
        <div className="banner"><Status tone="warning">Running without the Jardin server — the water model works, but Home Assistant sensors and valves need the server (<code>npm start</code> or the HA add-on).</Status></div>
      )}
      <div className="bed-tabs" role="tablist" aria-label="Beds">
        {garden.beds.map((b) => (
          <BedTab key={b.id} bed={b} active={b.id === bed.id} onClick={() => setSelectedBedId(b.id)} />
        ))}
      </div>
      <BedWater key={bed.id} bed={bed} entities={entities} />
    </div>
  );
}

function BedTab({ bed, active, onClick }: { bed: Bed; active: boolean; onClick: () => void }) {
  const { weather, irrigation } = useGarden();
  const reading = useReading(bed);
  const ev = weather ? evaluateBed(bed, weather, irrigation?.events ?? [], reading) : null;
  const watering = irrigation?.active.some((r) => r.bedId === bed.id);
  const tone = !ev ? 'info' : ev.rec.action === 'water-now' ? 'critical' : ev.rec.action === 'water-soon' ? 'warning' : 'good';
  return (
    <button role="tab" aria-selected={active} className={active ? 'active' : ''} onClick={onClick}>
      {bed.name}{' '}
      {watering ? <Status tone="info">watering</Status> : ev && <Status tone={tone}>{ev.rec.action === 'water-now' ? 'dry' : ev.rec.action === 'water-soon' ? 'soon' : 'ok'}</Status>}
    </button>
  );
}

/**
 * One bed. The cards are, in reading order: summary · charts · log (main column) and control · setup
 * (side column); on a phone the columns dissolve and Control moves up to second place (styles.css).
 * Nothing in Control needs the forecast, so it stays usable when the weather can't be loaded.
 */
function BedWater({ bed, entities }: { bed: Bed; entities: HaEntityLite[] }) {
  const { garden, update, weather, weatherError, refreshWeather, irrigation, refreshIrrigation, server, staleSensors } = useGarden();
  const reading = useReading(bed);
  const stale = bed.irrigation.moistureEntity ? staleSensors[bed.id] : undefined;
  const staleNotice = stale && (
    <p><Status tone="warning">Soil sensor is stale: it last reported {agoWords(stale.hours)} ago, so its reading is ignored.</Status></p>
  );
  const [minutes, setMinutes] = useState<number | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [confirmAuto, setConfirmAuto] = useState(false);
  const [allLog, setAllLog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [history, setHistory] = useState<{ t: number; v: number }[]>([]);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (server && bed.irrigation.moistureEntity) api.history(bed.irrigation.moistureEntity, 24 * 7).then(setHistory, () => setHistory([]));
  }, [server, bed.irrigation.moistureEntity]);

  const ev = useMemo(() => (weather ? evaluateBed(bed, weather, irrigation?.events ?? [], reading) : null), [bed, weather, irrigation, reading]);
  const setIrr = (patch: Partial<BedIrrigation>) => update((g) => ({ ...g, beds: g.beds.map((b) => (b.id === bed.id ? { ...b, irrigation: { ...b.irrigation, ...patch } } : b)) }));
  const active = irrigation?.active.find((r) => r.bedId === bed.id);
  const decision = irrigation?.decisions[bed.id];
  const events = (irrigation?.events ?? []).filter((e) => e.bedId === bed.id).slice(-12).reverse();
  const area = bed.widthFt * bed.lengthFt;
  const valve = bed.irrigation.valveEntity;
  const mode = bed.irrigation.mode;
  // Automatic opens a real valve from the server: it needs both, and is confirmed with what it will do.
  const blocker = autoWateringBlocker(server, bed.irrigation);
  const autoBlocked = blocker === 'no-server' ? 'needs the Jardin server' : blocker === 'no-valve' ? 'link a valve first' : null;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      await refreshIrrigation();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const chooseMode = (m: IrrigationMode) => {
    if (m === 'auto' && mode !== 'auto') return setConfirmAuto(true);
    setConfirmAuto(false);
    setIrr({ mode: m });
  };

  const rec = ev?.rec;
  const runMin = minutes ?? Math.max(1, Math.round(rec?.minutes || 10));
  const remaining = active ? Math.max(0, (Date.parse(active.endsAt) - now) / 1000) : 0;

  let summary: ReactNode;
  let charts: ReactNode = null;
  if (!weather || !ev || !rec) {
    summary = (
      <section className="card water-summary">
        <h3>{bed.name} · {area} sq ft</h3>
        {staleNotice}
        {weatherError ? (
          <>
            <p><Status tone="critical">Couldn’t load the weather: {weatherError}</Status> <button onClick={refreshWeather}>Try again</button></p>
            <p className="muted small">
              The water balance needs rain and evaporation from the forecast, so there’s no recommendation until it loads.
              {reading != null && <> The sensor reads <b className="tabular">{reading.toFixed(1)}%</b>.</>}{' '}
              {server ? (valve ? 'You can still run the valve and log hand watering under Control.' : 'You can still log hand watering under Control.') : null}
            </p>
          </>
        ) : <p className="muted">Loading weather…</p>}
      </section>
    );
  } else {
    const days = ev.sim.days;
    const todayIdx = days.findIndex((d) => d.date === weather.today);
    const fcFrom = days.findIndex((d) => d.forecast);
    const labels = days.map((d) => fmtDate(d.date, { month: 'numeric', day: 'numeric' }));
    const todayDay = days[todayIdx] ?? days[days.length - 1];
    const recTone = rec.action === 'water-now' ? 'critical' : rec.action === 'water-soon' ? 'warning' : rec.action === 'rain-expected' ? 'info' : 'good';
    summary = (
      <section className="card water-summary">
        <div className="row between wrap gap">
          <h3>{bed.name} · {area} sq ft</h3>
          <Status tone={recTone}>{rec.message}</Status>
        </div>
        {staleNotice}
        <div className="stats">
          <Stat label="Soil water available" value={`${Math.round(todayDay.available * 100)}%`} sub={ev.sensorFraction != null ? `sensor ${reading?.toFixed(1)}% → calibrated` : stale ? 'modelled (sensor stale)' : 'modelled (no sensor)'} />
          <Stat label="Root zone holds" value={`${mmToIn(ev.sim.taw).toFixed(2)}"`} sub={`refill below ${Math.round((1 - ev.sim.raw / ev.sim.taw) * 100)}% (most sensitive crop)`} />
          <Stat label="Plants use today" value={`${mmToIn(todayDay.etc).toFixed(2)}"`} sub={`${gallonsForDepth(bed, todayDay.etc).toFixed(1)} gal`} />
          <Stat label={rec.action === 'water-now' ? 'Water now' : 'Next watering'} value={rec.depthMm > 0 ? `${mmToIn(rec.depthMm).toFixed(2)}"` : '—'} sub={rec.depthMm > 0 ? `${rec.gallons.toFixed(1)} gal · ${rec.minutes.toFixed(0)} min${rec.date ? ' · ~' + fmtDate(rec.date) : ''}` : 'not needed'} />
        </div>
        <Meter value={todayDay.available} tone={todayDay.available < 1 - ev.sim.raw / ev.sim.taw ? 'critical' : todayDay.available < 1 - (0.7 * ev.sim.raw) / ev.sim.taw ? 'warning' : 'good'} label="Soil water available" />
      </section>
    );
    charts = (
      <section className="card water-charts">
        <Chart
          ariaLabel="Root-zone water available over time"
          title="Soil water available — past 30 days and 16-day forecast"
          labels={labels}
          formatLabel={(_, i) => fmtDate(days[i].date, { weekday: 'short', month: 'short', day: 'numeric' })}
          series={[{ id: 'avail', label: 'Available water', color: 'var(--series-1)', kind: 'line', values: days.map((d) => d.available * 100) }]}
          refLines={[{ y: (1 - ev.sim.raw / ev.sim.taw) * 100, label: 'Refill point' }]}
          forecastFrom={fcFrom >= 0 ? fcFrom : undefined}
          yMin={0}
          yMax={100}
          format={(v) => `${v.toFixed(0)}%`}
        />
        <Chart
          ariaLabel="Daily water in and out"
          title="Daily water in (rain, irrigation) and out (crop use), inches"
          labels={labels}
          formatLabel={(_, i) => fmtDate(days[i].date, { weekday: 'short', month: 'short', day: 'numeric' })}
          series={[
            { id: 'rain', label: 'Effective rain', color: 'var(--series-1)', kind: 'bar', stack: 'in', values: days.map((d) => mmToIn(d.effRain)) },
            { id: 'irr', label: 'Irrigation', color: 'var(--series-3)', kind: 'bar', stack: 'in', values: days.map((d) => mmToIn(d.irrigation)) },
            { id: 'etc', label: 'Crop water use', color: 'var(--series-2)', kind: 'bar', stack: 'out', values: days.map((d) => -mmToIn(d.etc)) },
          ]}
          forecastFrom={fcFrom >= 0 ? fcFrom : undefined}
          format={(v) => `${v.toFixed(2)}"`}
          height={170}
        />
        {history.length > 1 && <SensorHistory bed={bed} history={history} />}
      </section>
    );
  }

  return (
    <div className="water-layout">
      <div className="water-main">
        {summary}
        {charts}
        {!charts && history.length > 1 && <section className="card water-charts"><SensorHistory bed={bed} history={history} /></section>}

        <section className="card water-log">
          <h3>Watering log</h3>
          {events.length === 0 ? <p className="muted">No watering recorded yet.</p> : (
            <table className="table">
              <thead><tr><th>When</th><th>Minutes</th><th>Depth</th><th>Source</th><th>Note</th></tr></thead>
              <tbody>
                {(allLog ? events : events.slice(0, LOG_ROWS)).map((e) => (
                  <tr key={e.id}>
                    <td className="tabular">{new Date(e.start).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
                    <td className="tabular">{e.minutes}</td>
                    <td className="tabular">{mmToIn(e.depthMm).toFixed(2)}"</td>
                    <td>{e.source}</td>
                    <td className="muted">{e.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {events.length > LOG_ROWS && (
            <button className="link small" onClick={() => setAllLog((v) => !v)}>{allLog ? 'Show fewer' : `Show ${events.length - LOG_ROWS} more`}</button>
          )}
        </section>
      </div>

      <aside className="side-col water-side">
        <section className="card water-control">
          <h3>Control</h3>
          {active ? (
            <>
              <Status tone="info">Watering — {Math.floor(remaining / 60)}:{String(Math.floor(remaining % 60)).padStart(2, '0')} left ({active.source})</Status>
              <button className="danger" disabled={busy} onClick={() => act(() => api.stop(bed.id))}>Stop now</button>
            </>
          ) : (
            <>
              {/* Without a valve the only thing to do here is log hand watering — no dead "Water now" button. */}
              {!valve && <p className="muted small">No valve linked — <button className="link small" onClick={() => setSetupOpen(true)}>connect one</button> to water from here. Watered by hand? Log it so the model knows.</p>}
              <div className="row gap">
                <NumberInput value={runMin} min={1} max={120} suffix="min" label="Minutes to water" onChange={(v) => setMinutes(v)} />
                {valve
                  ? <button className="primary" disabled={!server || busy} onClick={() => act(() => api.run(bed.id, runMin))}>Water now</button>
                  : <button disabled={!server || busy} onClick={() => act(() => api.log(bed.id, runMin, 'hand watered'))}>Log hand watering</button>}
              </div>
              <p className="muted small">≈ {(runMin * bed.irrigation.flowGpm).toFixed(1)} gal · {mmToIn(((runMin * bed.irrigation.flowGpm * bed.irrigation.efficiency) / 0.623 / area) * 25.4).toFixed(2)}" to the root zone</p>
              {valve && <button disabled={!server || busy} onClick={() => act(() => api.log(bed.id, runMin, 'hand watered'))}>Log hand watering ({runMin} min equivalent)</button>}
            </>
          )}
          {err && <Status tone="critical">{err}</Status>}
          <Field label="Mode" hint={confirmAuto ? undefined : mode === 'auto' ? `Waters automatically between ${bed.irrigation.windowStartHour}:00 and ${bed.irrigation.windowEndHour}:00 when the model says the root zone has passed the refill point, unless rain is expected.` : mode === 'suggest' ? 'Shows recommendations only.' : 'No recommendations or automation.'}>
            <select value={confirmAuto ? 'auto' : mode} onChange={(e) => chooseMode(e.target.value as IrrigationMode)}>
              <option value="off">Off</option>
              <option value="suggest">Suggest only</option>
              <option value="auto" disabled={!!autoBlocked && mode !== 'auto'}>Automatic{autoBlocked && mode !== 'auto' ? ` (${autoBlocked})` : ''}</option>
            </select>
          </Field>
          {confirmAuto && (
            <div className="inset-note" role="group" aria-label="Turn on automatic watering">
              <p className="small">{autoSummary(bed.irrigation)}</p>
              <div className="row gap wrap">
                <button className="primary" disabled={!!autoBlocked} onClick={() => { setConfirmAuto(false); setIrr({ mode: 'auto' }); }}>Turn on Automatic</button>
                <button onClick={() => setConfirmAuto(false)}>Cancel</button>
                <button className="link small" onClick={() => setSetupOpen(true)}>Change the window or limits</button>
              </div>
            </div>
          )}
          {mode === 'auto' && autoBlocked && <Status tone="warning">Automatic is on, but it {blocker === 'no-valve' ? 'has no valve to open — link one below' : 'needs the Jardin server'}: nothing will be watered.</Status>}
          {decision && <p className="small">Last automatic check {new Date(decision.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}: <b>{decision.action}</b> — {decision.message}</p>}
        </section>

        <details className="card water-setup" open={setupOpen} onToggle={(e) => setSetupOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>Sensor, valve &amp; system</summary>
          <datalist id="ha-sensors">{entities.filter((e) => e.id.startsWith('sensor.')).map((e) => <option key={e.id} value={e.id}>{e.name} ({e.state}{e.unit ?? ''})</option>)}</datalist>
          <datalist id="ha-valves">{entities.filter((e) => /^(switch|valve|input_boolean)\./.test(e.id)).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</datalist>
          <Field label="Soil moisture sensor"><input list="ha-sensors" value={bed.irrigation.moistureEntity ?? ''} placeholder="sensor.bed_1_soil_moisture" onChange={(e) => setIrr({ moistureEntity: e.target.value || undefined })} /></Field>
          <Field label="Valve / switch"><input list="ha-valves" value={valve ?? ''} placeholder="switch.bed_1_valve" onChange={(e) => setIrr({ valveEntity: e.target.value || undefined })} /></Field>
          {/* Calibration only means something once a sensor is linked. */}
          {bed.irrigation.moistureEntity && (
            <>
              <h4>Sensor calibration</h4>
              <p className="muted small">Cheap capacitive sensors read “%” that isn’t true water content. Record a reading when the bed is dry enough that plants droop, and one an hour after a deep soak.</p>
              <div className="grid2">
                <Field label="Dry reading"><NumberInput value={bed.irrigation.sensorDry} onChange={(v) => setIrr({ sensorDry: v })} /></Field>
                <Field label="Wet reading"><NumberInput value={bed.irrigation.sensorWet} onChange={(v) => setIrr({ sensorWet: v })} /></Field>
              </div>
              {reading != null && (
                <div className="row gap wrap small">
                  <span>Current: <b className="tabular">{reading.toFixed(1)}</b></span>
                  <button className="small" onClick={() => setIrr({ sensorDry: +reading.toFixed(1) })}>Use as dry</button>
                  <button className="small" onClick={() => setIrr({ sensorWet: +reading.toFixed(1) })}>Use as wet</button>
                </div>
              )}
            </>
          )}
          <h4>System</h4>
          <div className="grid2">
            <Field label="Flow (whole bed)"><NumberInput value={bed.irrigation.flowGpm} step={0.05} min={0.01} max={50} suffix="gal/min" onChange={(v) => setIrr({ flowGpm: v })} /></Field>
            <Field label="Efficiency"><NumberInput value={bed.irrigation.efficiency} step={0.05} min={0.1} max={1} onChange={(v) => setIrr({ efficiency: v })} /></Field>
          </div>
          <p className="muted small">Drip: 0.5 gph emitters at 12" spacing on a 4×8 bed ≈ 0.27 gal/min. Measure by running into a bucket for a minute.</p>
          {/* The window, run cap and rain skip are only read by Automatic (server/irrigation.ts), so they appear with it. */}
          {mode === 'auto' || confirmAuto ? (
            <>
              <h4>Automatic watering</h4>
              <div className="grid2">
                <Field label="Window start"><NumberInput value={bed.irrigation.windowStartHour} min={0} max={23} suffix="h" onChange={(v) => setIrr({ windowStartHour: Math.round(v) })} /></Field>
                <Field label="Window end"><NumberInput value={bed.irrigation.windowEndHour} min={0} max={24} suffix="h" onChange={(v) => setIrr({ windowEndHour: Math.round(v) })} /></Field>
                <Field label="Max run"><NumberInput value={bed.irrigation.maxMinutes} min={1} max={120} suffix="min" onChange={(v) => setIrr({ maxMinutes: v })} /></Field>
                <Field label="Skip if rain ≥"><NumberInput value={bed.irrigation.rainSkipIn} step={0.05} min={0} max={5} suffix="in" onChange={(v) => setIrr({ rainSkipIn: v })} /></Field>
              </div>
            </>
          ) : (
            <p className="muted small">The watering window, run limit and rain skip appear here when Mode is Automatic.</p>
          )}
          <p className="muted small">{garden.site.name}{weather ? ` · weather from Open-Meteo (${weather.timezone})` : ''}.</p>
        </details>
      </aside>
    </div>
  );
}

/** Watering log rows shown before "Show more": the latest few are what you check. */
const LOG_ROWS = 5;

function SensorHistory({ bed, history }: { bed: Bed; history: { t: number; v: number }[] }) {
  return (
    <Chart
      ariaLabel="Soil moisture sensor history"
      title={`Sensor history — ${bed.irrigation.moistureEntity} (raw %)`}
      labels={history.map((p) => new Date(p.t).toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' }))}
      formatLabel={(_, i) => new Date(history[i].t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
      series={[{ id: 'm', label: 'Moisture', color: 'var(--series-1)', kind: 'line', values: history.map((p) => p.v) }]}
      refLines={[{ y: bed.irrigation.sensorDry, label: 'Dry' }, { y: bed.irrigation.sensorWet, label: 'Wet' }]}
      format={(v) => `${v.toFixed(0)}%`}
      height={160}
    />
  );
}
