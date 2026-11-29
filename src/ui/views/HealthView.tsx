import { useMemo, useState } from 'react';
import { useGarden } from '../store.tsx';
import { diseaseRisks, pestRisks, plannedHealth, wetnessByDay, PESTS, RISK_ORDER, type RiskItem, type SeasonHealthGuide } from '../../core/health.ts';
import { seasonOfDate } from '../../core/succession.ts';
import { PLANT_BY_ID } from '../../core/plants.ts';
import { addDays, fmtDate, isoDate, parseIso, uid } from '../../core/util.ts';
import { Chart } from '../components/Chart.tsx';
import { Status } from '../components/Field.tsx';
import { EmptyState, PageHeader } from '../components/Page.tsx';
import { PlantIcon } from '../components/PlantIcon.tsx';

const TONE = { high: 'critical', watch: 'warning', low: 'good' } as const;
const LABEL = { high: 'Act now', watch: 'Watch', low: 'Low' } as const;

export function HealthView() {
  const { garden, update, weather, weatherError, refreshWeather, seasonWeather } = useGarden();
  const [plantId, setPlantId] = useState('');
  const [kind, setKind] = useState<'pest' | 'disease' | 'treatment'>('treatment');
  const [text, setText] = useState('');

  const risks = useMemo(() => {
    if (!weather) return [] as RiskItem[];
    const p = seasonWeather ? pestRisks(garden, seasonWeather) : [];
    const d = diseaseRisks(garden, weather.hourly, weather.today);
    return [...d, ...p].sort((a, b) => RISK_ORDER[a.level] - RISK_ORDER[b.level]);
  }, [garden, weather, seasonWeather]);

  const wet = useMemo(() => {
    if (!weather?.hourly) return [];
    const from = isoDate(addDays(parseIso(weather.today), -10));
    const to = isoDate(addDays(parseIso(weather.today), 7));
    return wetnessByDay(weather.hourly).filter((d) => d.date >= from && d.date <= to);
  }, [weather]);

  const guide = useMemo(() => {
    if (!weather) return null;
    const refDays = seasonWeather?.normals?.length ? seasonWeather.normals : seasonWeather?.days;
    return plannedHealth(garden, parseIso(weather.today), refDays);
  }, [garden, weather, seasonWeather]);

  if (!weather && weatherError)
    return (
      <div className="view">
        <PageHeader title="Plant health" />
        <section className="card">
          <Status tone="critical">Couldn’t load the weather: {weatherError}</Status> <button onClick={refreshWeather}>Try again</button>
          <p className="muted small">Pest and disease pressure is worked out from temperatures and leaf wetness, so this page needs the forecast.</p>
        </section>
      </div>
    );
  if (!weather) return <div className="view"><p className="muted">Loading weather…</p></div>;
  const crops = [...new Set(garden.beds.flatMap((b) => b.plantings.map((p) => p.plantId)))];
  const log = [...garden.journal].filter((e) => ['pest', 'disease', 'treatment'].includes(e.kind)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  const fcFrom = wet.findIndex((d) => d.date > weather.today);
  const currentSeason = seasonOfDate(garden.site, parseIso(weather.today));
  const hasGuide = !!guide && (guide.pests.length > 0 || guide.diseases.length > 0);

  return (
    <div className="view health-view">
      <PageHeader title="Plant health"
        sub={<>Pest timing from {seasonWeather ? `degree-days since ${fmtDate(seasonWeather.biofix, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'degree-days (loading this year’s weather…)'} · disease pressure from hourly humidity and temperature</>} />
      <div className="health-layout">
        <div className="col">
          {risks.length === 0 && !hasGuide && (
            <EmptyState icon="health" title={crops.length ? 'Nothing to watch right now' : 'No crops to watch yet'}>
              <p>{crops.length
                ? 'None of the pests and diseases Jardin models affect the crops in your plan at this time of year.'
                : 'Once you plan crops, this page times pest arrivals from local degree-days and flags disease weather (long wet spells) before it hits.'}</p>
              <p className="small">Models cover tomatoes, potatoes, squash and cucumbers, cabbage-family crops, onions and garlic, beans, corn and basil.</p>
            </EmptyState>
          )}
          {risks.length === 0 && hasGuide && guide && <SeasonOutlook guide={guide} />}
          {risks.map((r) => (
            <section key={r.id} className={`card risk risk-${r.level}`}>
              <div className="row between wrap gap">
                <h3><span aria-hidden="true">{r.icon}</span> {r.name}</h3>
                <Status tone={TONE[r.level]}>{LABEL[r.level]}</Status>
              </div>
              <p><b>{r.headline}</b></p>
              <p className="small">{r.action}</p>
              {r.progress && <DdBar r={r} />}
              <p className="muted small">Affects: {r.crops.map((c, i) => <span key={c}>{i ? ', ' : ''}<PlantIcon id={c} /> {PLANT_BY_ID[c]?.name ?? c}</span>)}{r.detail ? ` · ${r.detail}` : ''}</p>
            </section>
          ))}
          {risks.length > 0 && hasGuide && guide && guide.season !== currentSeason && (
            <details className="card">
              <summary><b>What to expect in {guide.season}</b> <span className="muted small">· {guide.pests.length} pest{guide.pests.length === 1 ? '' : 's'}, {guide.diseases.length} disease{guide.diseases.length === 1 ? '' : 's'}</span></summary>
              <SeasonOutlook guide={guide} embedded />
            </details>
          )}
        </div>
        <aside className="side-col">
          {wet.length > 0 && (
            <section className="card">
              <Chart
                ariaLabel="Leaf wetness hours per day"
                title="Leaf-wetness hours per day"
                labels={wet.map((d) => fmtDate(d.date, { month: 'numeric', day: 'numeric' }))}
                formatLabel={(_, i) => fmtDate(wet[i].date, { weekday: 'short', month: 'short', day: 'numeric' })}
                series={[{ id: 'wet', label: 'Wet hours', color: 'var(--series-1)', kind: 'bar', values: wet.map((d) => d.wetHours) }]}
                refLines={[{ y: 6, label: '6 h' }]}
                forecastFrom={fcFrom >= 0 ? fcFrom : undefined}
                format={(v) => `${v.toFixed(0)} h`}
                height={180}
              />
              <p className="muted small">Hours with humidity ≥ 90% or rain. Most leaf diseases need 6+ wet hours to infect.</p>
            </section>
          )}
          <section className="card">
            <h3>Log a sighting or treatment</h3>
            <p className="muted small">Logging a treatment on tomatoes resets the early-blight (TOMCAST) count.</p>
            <form className="col gap" onSubmit={(e) => {
              e.preventDefault();
              update((g) => ({ ...g, journal: [...g.journal, { id: uid('j'), date: weather.today, kind, plantId: plantId || undefined, text: text.trim() || undefined }] }));
              setText('');
            }}>
              <div className="row gap wrap">
                <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Type">
                  <option value="treatment">🧴 Treatment / spray</option>
                  <option value="pest">🐛 Pest seen</option>
                  <option value="disease">🍂 Disease seen</option>
                </select>
                <select value={plantId} onChange={(e) => setPlantId(e.target.value)} aria-label="Crop">
                  <option value="">All crops</option>
                  {crops.map((c) => <option key={c} value={c}>{PLANT_BY_ID[c]?.name}</option>)}
                </select>
              </div>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. copper spray; hornworm on tomato B2" aria-label="Details" />
              <button type="submit" className="primary">Log</button>
            </form>
            {log.length > 0 && (
              <ul className="journal-mini">
                {log.map((e) => <li key={e.id}><span className="muted small tabular">{fmtDate(e.date)}</span> {e.kind === 'treatment' ? '🧴' : e.kind === 'pest' ? '🐛' : '🍂'} {e.plantId ? PLANT_BY_ID[e.plantId]?.name + ': ' : ''}{e.text}</li>)}
              </ul>
            )}
          </section>
          <section className="card muted small">
            <p>Pests modelled: {PESTS.map((p) => p.name).join(', ')}. Degree-day thresholds are approximate figures from US extension services — use them to know when to start scouting and get covers on, not as guarantees.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function DdBar({ r }: { r: RiskItem }) {
  const model = PESTS.find((p) => p.id === r.id);
  if (!model || !r.progress) return null;
  const max = model.events[model.events.length - 1].dd * 1.4;
  return (
    <div className="ddbar" aria-label={`${Math.round(r.progress.dd)} degree-days accumulated`}>
      <div className="ddbar-track">
        <div className="ddbar-fill" style={{ width: `${Math.min(100, (r.progress.dd / max) * 100)}%` }} />
        {model.events.map((e) => (
          <span key={e.dd} className="ddbar-mark" style={{ left: `${(e.dd / max) * 100}%` }} title={`${e.dd} DD: ${e.label}`} />
        ))}
      </div>
      <div className="row between small muted tabular">
        <span>{Math.round(r.progress.dd)} DD{r.progress.dd > max ? ' (past the scale)' : ''} · base {r.progress.base}°F</span>
        <span>{model.events.map((e) => `${e.dd}: ${e.label}`).join(' · ')}</span>
      </div>
    </div>
  );
}

/** Out-of-season outlook (5.5): what to expect for the crops planned in the upcoming season. */
function SeasonOutlook({ guide, embedded = false }: { guide: SeasonHealthGuide; embedded?: boolean }) {
  return (
    <>
      {!embedded && (
        <section className="card">
          <div className="row between wrap gap">
            <h3>What to expect for your {guide.season} plan</h3>
            <Status tone="good">Nothing active today</Status>
          </div>
          <p className="small muted">
            Nothing in the beds needs pest or disease attention right now. Below are the pests and diseases that affect the crops planned for <b>{guide.season}</b>,
            when they typically arrive, and what to have ready before they show up.
          </p>
        </section>
      )}
      {guide.pests.length > 0 && (
        <section className={embedded ? '' : 'card'}>
          <h4>Insect pests to watch in {guide.season} <span className="muted small">· timed by degree-days</span></h4>
          <ul className="agenda-list">
            {guide.pests.map((p) => (
              <li key={p.id} className="agenda-item">
                <span className="agenda-icon" aria-hidden="true">{p.icon}</span>
                <div className="grow">
                  <div className="row between wrap gap">
                    <b>{p.name}</b>
                    {/* Dates first; the degree-day thresholds behind them are in the tooltip. */}
                    <span className="small muted tabular" title={`${p.events.map((e) => `${e.dd} degree-days: ${e.label}`).join(' · ')} (base ${p.baseF}°F, counted from Jan 1)`}>
                      {p.events.map((e) => `${e.typicalDate ? `~${fmtDate(e.typicalDate)}` : `${e.dd} DD`}: ${e.label}`).join(' · ')}
                    </span>
                  </div>
                  <div className="small">{p.prevention}</div>
                  <div className="muted small">Affects: {p.crops.map((c, i) => <span key={c}>{i ? ', ' : ''}<PlantIcon id={c} /> {PLANT_BY_ID[c]?.name ?? c}</span>)}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {guide.diseases.length > 0 && (
        <section className={embedded ? '' : 'card'}>
          <h4>Diseases &amp; weather stress in {guide.season} <span className="muted small">· preventative steps</span></h4>
          <ul className="agenda-list">
            {guide.diseases.map((d) => (
              <li key={d.id} className="agenda-item">
                <span className="agenda-icon" aria-hidden="true">{d.icon}</span>
                <div className="grow">
                  <div><b>{d.name}</b></div>
                  <div className="small">{d.prevention}</div>
                  <div className="muted small">Triggered by: {d.conditions}</div>
                  <div className="muted small">Affects: {d.crops.map((c, i) => <span key={c}>{i ? ', ' : ''}<PlantIcon id={c} /> {PLANT_BY_ID[c]?.name ?? c}</span>)}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
