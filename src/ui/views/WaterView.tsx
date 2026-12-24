import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Bed, BedIrrigation, IrrigationMode } from '../../core/model/types.ts';
import { useGarden } from '../state/garden.tsx';
import { api, type HaEntityLite } from '../api.ts';
import { MAX_MANUAL_MIN, autoSummary, autoWateringBlocker, isValveEntity } from '../../core/water/valves.ts';
import { evaluateBed } from '../../core/water/balance.ts';
import { gallonsForDepth } from '../../core/water/soilwater.ts';
import { fmtDate, mmToIn } from '../../core/shared/util.ts';
import { agoWords } from '../../core/water/sensors.ts';
import { Chart, Meter } from '../components/Chart.tsx';
import { Field, NumberInput, Status } from '../components/Field.tsx';
import { EmptyState, HelpTip, PageHeader } from '../components/Page.tsx';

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
      <PageHeader
        title="Water"
        help={
          <HelpTip label="How watering recommendations work">
            <p>Root-zone water is modelled from the forecast, each bed’s sun and soil, and any linked moisture sensor. Recommendations account for expected rain before suggesting a run.</p>
          </HelpTip>
        }
      />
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
  const action = ev?.rec.action;
  return (
    <button role="tab" aria-selected={active} className={active ? 'active' : ''} onClick={onClick}>
      <span>{bed.name}</span>
      {watering ? (
        <Status tone="info">watering</Status>
      ) : action === 'water-now' ? (
        <Status tone="critical">dry</Status>
      ) : action === 'water-soon' ? (
        <Status tone="warning">soon</Status>
      ) : action === 'rain-expected' ? (
        <Status tone="info">rain</Status>
      ) : ev ? (
        <span className="muted small">ok</span>
      ) : null}
    </button>
  );
}

/** What is typed only reaches the garden once it names something that can hold back water. */
function ValveField({ value, onChange }: { value: string | undefined; onChange: (id: string | undefined) => void }) {
  const [typed, setTyped] = useState(value ?? '');
  const id = typed.trim();
  const change = (text: string) => {
    setTyped(text);
    const next = text.trim() || undefined;
    if (!next || isValveEntity(next)) onChange(next);
  };
  return (
    <>
      <Field label="Valve / switch"><input list="ha-valves" value={typed} placeholder="switch.bed_1_valve" onChange={(e) => change(e.target.value)} /></Field>
      {id.includes('.') && !isValveEntity(id) && <Status tone="warning">Not saved: Jardin only opens switch.*, valve.* or input_boolean.* entities.</Status>}
    </>
  );
}

type ChartTab = 'avail' | 'flow' | 'sensor';

/**
 * One bed. In reading order: summary hero · charts · log (main column) and control · setup
 * (side column); on phones the columns dissolve so Control sits right below the summary.
 * Nothing in Control needs the forecast, so it stays usable when weather can't be loaded.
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
  const [chartTab, setChartTab] = useState<ChartTab>('avail');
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
  // A big deficit on a slow line can ask for hours; a single run (and a logged one) stops at the cap.
  const runMin = minutes ?? Math.min(MAX_MANUAL_MIN, Math.max(1, Math.round(rec?.minutes || 10)));
  const remaining = active ? Math.max(0, (Date.parse(active.endsAt) - now) / 1000) : 0;
  const activeChartTab: ChartTab = chartTab === 'sensor' && history.length <= 1 ? 'avail' : chartTab;

  let summary: ReactNode;
  let charts: ReactNode = null;
  if (!weather || !ev || !rec) {
    summary = (
      <section className="card water-summary">
        <div className="row between wrap gap">
          <h3>{bed.name}</h3>
          <span className="muted small tabular">{area} sq ft</span>
        </div>
        {staleNotice}
        {weatherError ? (
          <>
            <p><Status tone="critical">Couldn’t load the weather: {weatherError}</Status> <button className="small" onClick={refreshWeather}>Try again</button></p>
            <p className="muted small">
              The water balance needs rain and evaporation from the forecast, so there’s no recommendation until it loads.
              {reading != null && <> The sensor reads <b className="tabular">{reading.toFixed(1)}%</b>.</>}{' '}
              {server ? (valve ? 'You can still run the valve and log hand watering below.' : 'You can still log hand watering below.') : null}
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
    const refillFrac = ev.sim.taw > 0 ? 1 - ev.sim.raw / ev.sim.taw : 0.5;
    const refillPct = Math.round(refillFrac * 100);
    const recTone = rec.action === 'water-now' ? 'critical' : rec.action === 'water-soon' ? 'warning' : rec.action === 'rain-expected' ? 'info' : 'good';
    const meterTone = rec.action === 'water-now' ? 'critical' : rec.action === 'water-soon' ? 'warning' : rec.action === 'rain-expected' ? 'info' : 'good';
    const sourceLabel = ev.sensorFraction != null
      ? `sensor ${reading?.toFixed(1)}% · calibrated`
      : stale
        ? 'modelled (sensor stale)'
        : 'modelled';

    summary = (
      <section className="card water-summary">
        <div className="row between wrap gap">
          <div className="water-hero-metric">
            <span className="water-hero-pct tabular">{Math.round(todayDay.available * 100)}%</span>
            <span className="water-hero-meta">
              <span className="water-hero-label">soil water</span>
              <span className="muted small">{sourceLabel}</span>
            </span>
          </div>
          <span className="muted small tabular">{bed.name} · {area} sq ft</span>
        </div>

        <div className="water-rec-line">
          <Status tone={recTone}>{rec.message}</Status>
        </div>
        {staleNotice}

        <div className="water-meter-wrap">
          <Meter value={todayDay.available} tone={meterTone} refMark={refillFrac} refLabel={`Refill below ${refillPct}%`} label="Soil water available" />
          <div className="row between muted small tabular">
            <span>0%</span>
            <span>Refill below {refillPct}%</span>
            <span>100%</span>
          </div>
        </div>

        <dl className="metric-row metric-row-3">
          <div className="metric-item">
            <dt>Root zone</dt>
            <dd className="tabular">{mmToIn(ev.sim.taw).toFixed(2)}"</dd>
            <span className="metric-sub muted">holds max</span>
          </div>
          <div className="metric-item">
            <dt>Use today</dt>
            <dd className="tabular">{mmToIn(todayDay.etc).toFixed(2)}"</dd>
            <span className="metric-sub muted tabular">{gallonsForDepth(bed, todayDay.etc).toFixed(1)} gal</span>
          </div>
          <div className="metric-item">
            <dt>{rec.action === 'water-now' ? 'Water now' : 'Next watering'}</dt>
            <dd className="tabular">{rec.depthMm > 0 ? `${mmToIn(rec.depthMm).toFixed(2)}"` : '—'}</dd>
            <span className="metric-sub muted tabular">
              {rec.depthMm > 0 ? `${rec.gallons.toFixed(1)} gal · ${rec.minutes.toFixed(0)}m${rec.date ? ` · ~${fmtDate(rec.date)}` : ''}` : 'not needed'}
            </span>
          </div>
        </dl>
      </section>
    );

    charts = (
      <section className="section water-charts">
        <div className="section-head">
          <h3>History &amp; forecast</h3>
          <div className="segmented small" role="tablist" aria-label="Water charts">
            <button role="tab" aria-selected={activeChartTab === 'avail'} className={activeChartTab === 'avail' ? 'active' : ''} onClick={() => setChartTab('avail')}>Soil water</button>
            <button role="tab" aria-selected={activeChartTab === 'flow'} className={activeChartTab === 'flow' ? 'active' : ''} onClick={() => setChartTab('flow')}>Rain &amp; use</button>
            {history.length > 1 && (
              <button role="tab" aria-selected={activeChartTab === 'sensor'} className={activeChartTab === 'sensor' ? 'active' : ''} onClick={() => setChartTab('sensor')}>Sensor</button>
            )}
          </div>
        </div>
        {activeChartTab === 'avail' && (
          <Chart
            ariaLabel="Root-zone water available over time"
            title="Past 30 days & 16-day forecast"
            labels={labels}
            formatLabel={(_, i) => fmtDate(days[i].date, { weekday: 'short', month: 'short', day: 'numeric' })}
            series={[{ id: 'avail', label: 'Available water', color: 'var(--series-1)', kind: 'line', values: days.map((d) => d.available * 100) }]}
            refLines={[{ y: refillFrac * 100, label: 'Refill point' }]}
            forecastFrom={fcFrom >= 0 ? fcFrom : undefined}
            yMin={0}
            yMax={100}
            format={(v) => `${v.toFixed(0)}%`}
            height={185}
          />
        )}
        {activeChartTab === 'flow' && (
          <Chart
            ariaLabel="Daily water in and out"
            title="Daily rain, irrigation & crop water use (in)"
            labels={labels}
            formatLabel={(_, i) => fmtDate(days[i].date, { weekday: 'short', month: 'short', day: 'numeric' })}
            series={[
              { id: 'rain', label: 'Effective rain', color: 'var(--series-1)', kind: 'bar', stack: 'in', values: days.map((d) => mmToIn(d.effRain)) },
              { id: 'irr', label: 'Irrigation', color: 'var(--series-3)', kind: 'bar', stack: 'in', values: days.map((d) => mmToIn(d.irrigation)) },
              { id: 'etc', label: 'Crop water use', color: 'var(--series-2)', kind: 'bar', stack: 'out', values: days.map((d) => -mmToIn(d.etc)) },
            ]}
            forecastFrom={fcFrom >= 0 ? fcFrom : undefined}
            format={(v) => `${v.toFixed(2)}"`}
            height={185}
          />
        )}
        {activeChartTab === 'sensor' && history.length > 1 && <SensorHistory bed={bed} history={history} />}
      </section>
    );
  }

  const shownMode: IrrigationMode = confirmAuto ? 'auto' : mode;

  return (
    <div className="water-layout">
      <div className="water-main">
        {summary}
        {charts}
        {!charts && history.length > 1 && (
          <section className="section water-charts">
            <SensorHistory bed={bed} history={history} />
          </section>
        )}

        <details className="hairline-disclosure water-log">
          <summary>
            <span>Watering log</span>
            <span className="muted small tabular">{events.length ? `${events.length} run${events.length === 1 ? '' : 's'}` : 'No watering yet'}</span>
          </summary>
          <div className="hd-body">
            {events.length === 0 ? <p className="muted small">No watering recorded yet.</p> : (
              <div className="table-scroll">
                <table className="table">
                  <thead><tr><th>When</th><th>Min</th><th>Depth</th><th>Source</th><th>Note</th></tr></thead>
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
              </div>
            )}
            {events.length > LOG_ROWS && (
              <button className="link small" onClick={() => setAllLog((v) => !v)}>{allLog ? 'Show fewer' : `Show ${events.length - LOG_ROWS} more`}</button>
            )}
          </div>
        </details>
      </div>

      <aside className="side-col water-side">
        <section className="section water-control">
          <div className="section-head"><h3>Control</h3></div>
          {active ? (
            <div className="row between wrap gap">
              <Status tone="info">Watering — {Math.floor(remaining / 60)}:{String(Math.floor(remaining % 60)).padStart(2, '0')} left ({active.source})</Status>
              <button className="danger" disabled={busy} onClick={() => act(() => api.stop(bed.id))}>Stop now</button>
            </div>
          ) : (
            <>
              {!valve && <p className="muted small">No valve linked — <button className="link small" onClick={() => setSetupOpen(true)}>connect one</button> or log hand watering.</p>}
              <div className="row gap wrap">
                <NumberInput value={runMin} min={1} max={MAX_MANUAL_MIN} suffix="min" label="Minutes to water" onChange={(v) => setMinutes(v)} />
                {valve ? (
                  <button className="primary" disabled={!server || busy} onClick={() => act(() => api.run(bed.id, runMin))}>Water now</button>
                ) : (
                  <button disabled={!server || busy} onClick={() => act(() => api.log(bed.id, runMin, 'hand watered'))}>Log hand watering</button>
                )}
              </div>
              <div className="row between wrap gap small">
                <span className="muted tabular">≈ {(runMin * bed.irrigation.flowGpm).toFixed(1)} gal · {mmToIn(((runMin * bed.irrigation.flowGpm * bed.irrigation.efficiency) / 0.623 / area) * 25.4).toFixed(2)}"</span>
                {valve && (
                  <button className="link small" disabled={!server || busy} onClick={() => act(() => api.log(bed.id, runMin, 'hand watered'))}>
                    Log hand watering
                  </button>
                )}
              </div>
            </>
          )}
          {err && <Status tone="critical">{err}</Status>}

          <div className="water-mode-row">
            <span className="field-label">Mode</span>
            <div className="segmented" role="radiogroup" aria-label="Irrigation mode">
              {([['off', 'Off'], ['suggest', 'Suggest'], ['auto', 'Auto']] as [IrrigationMode, string][]).map(([m, label]) => {
                const blocked = m === 'auto' && !!autoBlocked && mode !== 'auto';
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={shownMode === m}
                    className={shownMode === m ? 'active' : ''}
                    disabled={blocked}
                    title={blocked ? `Automatic (${autoBlocked})` : undefined}
                    onClick={() => chooseMode(m)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {!confirmAuto && mode === 'auto' && !autoBlocked && (
            <p className="muted small tabular">Auto: {bed.irrigation.windowStartHour}:00–{bed.irrigation.windowEndHour}:00 · max {bed.irrigation.maxMinutes} min</p>
          )}
          {!confirmAuto && mode !== 'auto' && autoBlocked && (
            <p className="muted small">Auto unavailable: {autoBlocked}.</p>
          )}

          {confirmAuto && (
            <div className="inset-note" role="group" aria-label="Turn on automatic watering">
              <p className="small">{autoSummary(bed.irrigation)}</p>
              <div className="row gap wrap">
                <button className="primary small" disabled={!!autoBlocked} onClick={() => { setConfirmAuto(false); setIrr({ mode: 'auto' }); }}>Turn on Automatic</button>
                <button className="small" onClick={() => setConfirmAuto(false)}>Cancel</button>
                <button className="link small" onClick={() => setSetupOpen(true)}>Change window or limits</button>
              </div>
            </div>
          )}
          {mode === 'auto' && autoBlocked && <Status tone="warning">Automatic is on, but it {blocker === 'no-valve' ? 'has no valve to open — link one below' : 'needs the Jardin server'}: nothing will be watered.</Status>}
          {decision && <p className="small muted">Last auto check {new Date(decision.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}: <b>{decision.action}</b> — {decision.message}</p>}
        </section>

        <details className="hairline-disclosure water-setup" open={setupOpen} onToggle={(e) => setSetupOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>
            <span>Sensor, valve &amp; system</span>
            <span className="muted small">{[bed.irrigation.moistureEntity && 'sensor', valve && 'valve'].filter(Boolean).join(' · ') || 'configure'}</span>
          </summary>
          <div className="hd-body">
            <datalist id="ha-sensors">{entities.filter((e) => e.id.startsWith('sensor.')).map((e) => <option key={e.id} value={e.id}>{e.name} ({e.state}{e.unit ?? ''})</option>)}</datalist>
            <datalist id="ha-valves">{entities.filter((e) => /^(switch|valve|input_boolean)\./.test(e.id)).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</datalist>
            <Field label="Soil moisture sensor"><input list="ha-sensors" value={bed.irrigation.moistureEntity ?? ''} placeholder="sensor.bed_1_soil_moisture" onChange={(e) => setIrr({ moistureEntity: e.target.value || undefined })} /></Field>
            <ValveField value={valve} onChange={(valveEntity) => setIrr({ valveEntity })} />
            {bed.irrigation.moistureEntity && (
              <>
                <h4>Sensor calibration</h4>
                <p className="muted small">Record a reading when the bed is dry enough that plants droop, and one an hour after a deep soak.</p>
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
              <p className="muted small">Watering window, run limit and rain skip appear here when Mode is Auto.</p>
            )}
            <p className="muted small">{garden.site.name}{weather ? ` · weather from Open-Meteo (${weather.timezone})` : ''}.</p>
          </div>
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
      height={185}
    />
  );
}
