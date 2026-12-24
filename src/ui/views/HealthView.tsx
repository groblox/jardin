import { useMemo, useState } from 'react';
import { useGarden } from '../state/garden.tsx';
import { diseaseRisks, wetnessByDay } from '../../core/care/diseases.ts';
import { pestRisks, PESTS } from '../../core/care/pests.ts';
import { plannedHealth, type SeasonHealthGuide } from '../../core/care/outlook.ts';
import { RISK_ORDER, type RiskItem } from '../../core/care/risk.ts';
import { seasonOfDate } from '../../core/planning/occupancy.ts';
import { PLANT_BY_ID } from '../../core/crops/plants.ts';
import { addDays, fmtDate, isoDate, parseIso, uid } from '../../core/shared/util.ts';
import { useMediaQuery } from '../hooks.ts';
import { Chart } from '../components/Chart.tsx';
import { Status } from '../components/Field.tsx';
import { EmptyState, HelpTip, PageHeader } from '../components/Page.tsx';
import { Icon } from '../components/Icon.tsx';
import { BottomSheet } from '../components/Overlay.tsx';
import { PlantIcon } from '../components/PlantIcon.tsx';

const TONE = { high: 'critical', watch: 'warning', low: 'good' } as const;
const LABEL = { high: 'Act now', watch: 'Watch', low: 'Low' } as const;

export function HealthView() {
  const { garden, update, weather, weatherError, refreshWeather, seasonWeather } = useGarden();
  const isMobile = useMediaQuery('(max-width: 900px)');
  const [logOpen, setLogOpen] = useState(false);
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
        <section className="section">
          <Status tone="critical">Couldn’t load the weather: {weatherError}</Status> <button className="small" onClick={refreshWeather}>Try again</button>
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
  const activeRisks = risks.filter((r) => r.level !== 'low');
  const lowRisks = risks.filter((r) => r.level === 'low');

  const submitLog = (e: React.FormEvent) => {
    e.preventDefault();
    update((g) => ({ ...g, journal: [...g.journal, { id: uid('j'), date: weather.today, kind, plantId: plantId || undefined, text: text.trim() || undefined }] }));
    setText('');
    setLogOpen(false);
  };

  const logForm = (
    <form className="col gap" onSubmit={submitLog}>
      <p className="muted small">Logging a treatment on tomatoes resets the early-blight (TOMCAST) count.</p>
      <div className="grid2">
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
      <div className="row gap wrap">
        <button type="submit" className="primary">Log entry</button>
        <button type="button" onClick={() => setLogOpen(false)}>Cancel</button>
      </div>
    </form>
  );

  return (
    <div className="view health-view">
      <PageHeader
        title="Plant health"
        sub={seasonWeather ? `Degree-days since ${fmtDate(seasonWeather.biofix, { month: 'short', day: 'numeric', year: 'numeric' })} · hourly humidity & temp` : 'Loading this year’s weather…'}
        help={
          <HelpTip label="About pest and disease models">
            <p><b>Pests modelled:</b> {PESTS.map((p) => p.name).join(', ')}.</p>
            <p className="muted">Degree-day thresholds are approximate figures from US extension services — use them to know when to start scouting and get covers on, not as guarantees.</p>
          </HelpTip>
        }
        actions={
          <button className="primary small with-icon" onClick={() => setLogOpen((o) => !o)}>
            <Icon name="plus" size={15} /> Log sighting
          </button>
        }
      />

      {isMobile ? (
        <BottomSheet open={logOpen} onClose={() => setLogOpen(false)} title="Log sighting or treatment">
          {logForm}
        </BottomSheet>
      ) : null}

      <div className="health-layout">
        <div className="col">
          {!isMobile && logOpen && (
            <section className="card health-log-panel">
              <div className="card-head">
                <h3>Log sighting or treatment</h3>
                <button type="button" className="link small" onClick={() => setLogOpen(false)}>Close</button>
              </div>
              {logForm}
            </section>
          )}

          {risks.length === 0 && !hasGuide && (
            <EmptyState icon="health" title={crops.length ? 'Nothing to watch right now' : 'No crops to watch yet'}>
              <p>{crops.length
                ? 'None of the pests and diseases Jardin models affect the crops in your plan at this time of year.'
                : 'Once you plan crops, this page times pest arrivals from local degree-days and flags disease weather (long wet spells) before it hits.'}</p>
            </EmptyState>
          )}

          {activeRisks.length > 0 && (
            <div className="col gap">
              {activeRisks.map((r) => (
                <section key={r.id} className={`section risk risk-${r.level}`}>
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
            </div>
          )}

          {lowRisks.length > 0 && (
            <details className="hairline-disclosure">
              <summary>
                <span>Low / passed risks</span>
                <span className="muted small">{lowRisks.length === 1 ? lowRisks[0].name : `${lowRisks.length} seasonal pests`}</span>
              </summary>
              <div className="hd-body col gap">
                {lowRisks.map((r) => (
                  <div key={r.id} className="risk-low-item">
                    <div className="row between wrap gap">
                      <b><span aria-hidden="true">{r.icon}</span> {r.name}</b>
                      <span className="muted small">{r.headline}</span>
                    </div>
                    <p className="small">{r.action}</p>
                    {r.progress && <DdBar r={r} />}
                    <p className="muted small">Affects: {r.crops.map((c, i) => <span key={c}>{i ? ', ' : ''}<PlantIcon id={c} /> {PLANT_BY_ID[c]?.name ?? c}</span>)}{r.detail ? ` · ${r.detail}` : ''}</p>
                  </div>
                ))}
              </div>
            </details>
          )}

          {risks.length === 0 && hasGuide && guide && <SeasonOutlook guide={guide} />}

          {risks.length > 0 && hasGuide && guide && (guide.season !== currentSeason || activeRisks.length > 0 || lowRisks.length > 0) && (
            <details className="hairline-disclosure">
              <summary>
                <span>What to expect in {guide.season}</span>
                <span className="muted small tabular">{guide.pests.length} pest{guide.pests.length === 1 ? '' : 's'}, {guide.diseases.length} disease{guide.diseases.length === 1 ? '' : 's'}</span>
              </summary>
              <div className="hd-body">
                <SeasonOutlook guide={guide} embedded />
              </div>
            </details>
          )}
        </div>

        <aside className="side-col">
          {wet.length > 0 && (
            <section className="section">
              <Chart
                ariaLabel="Leaf wetness hours per day"
                title="Leaf-wetness hours per day"
                labels={wet.map((d) => fmtDate(d.date, { month: 'numeric', day: 'numeric' }))}
                formatLabel={(_, i) => fmtDate(wet[i].date, { weekday: 'short', month: 'short', day: 'numeric' })}
                series={[{ id: 'wet', label: 'Wet hours', color: 'var(--series-1)', kind: 'bar', values: wet.map((d) => d.wetHours) }]}
                refLines={[{ y: 6, label: '6 h' }]}
                forecastFrom={fcFrom >= 0 ? fcFrom : undefined}
                format={(v) => `${v.toFixed(0)} h`}
                height={175}
              />
              <p className="muted small">Hours ≥ 90% humidity or rain · 6+ wet hours enables leaf disease.</p>
            </section>
          )}

          <section className="section">
            <div className="section-head">
              <h3>Health log</h3>
            </div>
            {log.length === 0 ? (
              <p className="muted small">No sightings or treatments logged yet.</p>
            ) : (
              <ul className="journal-mini hairline-list">
                {log.map((e) => (
                  <li key={e.id}>
                    <span className="muted small tabular">{fmtDate(e.date)}</span>{' '}
                    <span aria-hidden="true">{e.kind === 'treatment' ? '🧴' : e.kind === 'pest' ? '🐛' : '🍂'}</span>{' '}
                    {e.plantId ? `${PLANT_BY_ID[e.plantId]?.name}: ` : ''}{e.text}
                  </li>
                ))}
              </ul>
            )}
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
      <div className="row between wrap gap small muted tabular">
        <span>{Math.round(r.progress.dd)} DD{r.progress.dd > max ? ' (past scale)' : ''} · base {r.progress.base}°F</span>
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
        <section className="section">
          <div className="row between wrap gap">
            <h3>What to expect for {guide.season}</h3>
            <span className="muted small">Nothing active today</span>
          </div>
          <p className="small muted">Pests and diseases that affect your {guide.season} crops and when they typically arrive.</p>
        </section>
      )}
      {guide.pests.length > 0 && (
        <section className={embedded ? '' : 'section'}>
          <h4>Insect pests in {guide.season} <span className="muted small">· degree-days</span></h4>
          <ul className="agenda-list hairline-list">
            {guide.pests.map((p) => (
              <li key={p.id} className="agenda-item">
                <span className="agenda-icon" aria-hidden="true">{p.icon}</span>
                <div className="grow">
                  <div className="row between wrap gap">
                    <b>{p.name}</b>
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
        <section className={embedded ? '' : 'section'}>
          <h4>Diseases &amp; weather stress in {guide.season}</h4>
          <ul className="agenda-list hairline-list">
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
