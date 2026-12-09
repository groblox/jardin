import { useMemo, useState } from 'react';
import type { AgendaMark, JournalEntry, WeatherBundle } from '../../core/types.ts';
import { useGarden } from '../store.tsx';
import { api } from '../api.ts';
import { buildAgenda, upcomingTasks, type AgendaItem } from '../../core/today.ts';
import { TASK_LABEL, type Task } from '../../core/tasks.ts';
import { SNOOZE_CHOICES, addMarks, applyMarks, makeMark, markMessage } from '../../core/agendamarks.ts';
import { countWord, inWords, nextFrosts, nextInPlan, planCoverage, type PlanStep } from '../../core/seasonstrip.ts';
import { evaluateBed } from '../../core/water.ts';
import { occupancyAt } from '../../core/succession.ts';
import { PLANT_BY_ID } from '../../core/plants.ts';
import { WEATHER_CODES, frostDatesStale } from '../../core/weather.ts';
import { sunTimes } from '../../core/solar.ts';
import { heroMood } from '../../core/heromood.ts';
import { firstOpenStep, hasSampleData, setupSteps } from '../../core/setup.ts';
import { cToF, fmtDate, isoDate, mmToIn, parseIso, uid } from '../../core/util.ts';
import { fmtTime } from '../format.ts';
import { JOURNAL_KINDS, defaultJournalKind } from '../../core/journal.ts';
import { loadLastKind, saveLastKind } from '../prefs.ts';
import { useFrostEstimate } from '../frost.ts';
import { Meter } from '../components/Chart.tsx';
import { NumberInput, Status } from '../components/Field.tsx';
import { Icon } from '../components/Icon.tsx';
import { plainValues, SensorCard, useSensorValues } from '../sensors.tsx';
import { PlantIcon } from '../components/PlantIcon.tsx';
import { SeedlingsCard } from './SeedStart.tsx';

const GROUPS: { label: string; match: (p: number) => boolean }[] = [
  { label: 'Act today', match: (p) => p <= 1 },
  { label: 'This week', match: (p) => p === 2 },
  { label: 'When you have time', match: (p) => p === 3 },
];

type Row = { kind: 'item'; it: AgendaItem } | { kind: 'harvest'; bedId: string; items: AgendaItem[] };

/** Several "harvest X in Bed 2" items become one "Ready to pick in Bed 2" row. */
function groupRows(list: AgendaItem[]): Row[] {
  const out: Row[] = [];
  for (const it of list) {
    if (it.action?.kind === 'harvest' && it.bedId) {
      const g = out.find((r): r is Extract<Row, { kind: 'harvest' }> => r.kind === 'harvest' && r.bedId === it.bedId);
      if (g) g.items.push(it);
      else out.push({ kind: 'harvest', bedId: it.bedId, items: [it] });
    } else out.push({ kind: 'item', it });
  }
  return out.map((r) => (r.kind === 'harvest' && r.items.length === 1 ? { kind: 'item', it: r.items[0] } : r));
}

/** Stand-in when the forecast can't be fetched: tasks, seed starting, harvests and notes still work; weather alerts pause. */
function noWeather(lat: number, lon: number): WeatherBundle {
  const now = new Date();
  return {
    lat, lon, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, utcOffsetSeconds: -now.getTimezoneOffset() * 60,
    today: isoDate(now), daily: [], fetchedAt: '',
  };
}

export function TodayView() {
  const { garden, update, removeWithUndo, weather: liveWeather, weatherError, refreshWeather, seasonWeather, readings, irrigation, refreshIrrigation, server, setTab, setSelectedBedId } = useGarden();
  const sensors = useSensorValues();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const weather = useMemo(() => liveWeather ?? (weatherError ? noWeather(garden.site.lat, garden.site.lon) : null), [liveWeather, weatherError, garden.site.lat, garden.site.lon]);

  const items = useMemo(() => {
    if (!weather) return [];
    return buildAgenda({ garden, weather, season: seasonWeather ?? undefined, events: irrigation?.events ?? [], readings, activeRuns: irrigation?.active.map((r) => r.bedId), sensorValues: plainValues(sensors.values), soilProbes: sensors.probes });
  }, [garden, weather, seasonWeather, irrigation, readings, sensors.values, sensors.probes]);
  const upcoming = useMemo(() => (weather ? upcomingTasks(garden, weather.today) : []), [garden, weather]);
  const nextSteps = useMemo(() => (weather ? nextInPlan(garden, weather.today) : []), [garden, weather]);

  if (!weather) return <div className="view"><p className="muted">Loading today’s garden…</p></div>;

  const todayIso = weather.today;
  const today = weather.daily.find((d) => d.date === todayIso);
  const wc = today ? WEATHER_CODES[today.weatherCode ?? -1] : undefined;
  const td = parseIso(todayIso);
  const st = sunTimes(td.getFullYear(), td.getMonth(), td.getDate(), garden.site.lat, garden.site.lon);
  // What you marked done / snoozed / not-this-year (kept with the garden, so every device agrees).
  const visible = applyMarks(items, garden.agendaMarks, todayIso);
  const urgent = visible.filter((i) => i.priority <= 1).length;
  const next = weather.daily.filter((d) => d.date > todayIso).slice(0, 5);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(null);
    }
  };
  const addJournal = (e: Omit<JournalEntry, 'id' | 'date'>) => update((g) => ({ ...g, journal: [...g.journal, { id: uid('j'), date: todayIso, ...e }] }));
  const mark = (ids: string[], kind: AgendaMark['kind'], what: string, days?: number) => {
    const m = makeMark(kind, todayIso, days);
    const short = what.length > 60 ? `${what.slice(0, 57)}…` : what;
    removeWithUndo(`${markMessage(m, (iso) => fmtDate(iso, { weekday: 'short', month: 'short', day: 'numeric' }))}: ${short}`, (g) => ({ ...g, agendaMarks: addMarks(g.agendaMarks, ids, m, todayIso) }));
  };
  /** Finishing an item some other way (it was logged): hide it without a toast. */
  const markDone = (ids: string[]) => update((g) => ({ ...g, agendaMarks: addMarks(g.agendaMarks, ids, makeMark('done', todayIso), todayIso) }));
  const openBed = (bedId: string, tab: 'beds' | 'water' = 'beds') => { setSelectedBedId(bedId); setTab(tab); };
  const onHarvest = (plantingId: string, bedId: string, qty: number, unit: NonNullable<JournalEntry['unit']>) => {
    const pl = garden.beds.flatMap((b) => b.plantings).find((p) => p.id === plantingId);
    addJournal({ kind: 'harvest', bedId, plantingId, plantId: pl?.plantId, qty, unit });
  };

  return (
    <div className="view today-view">
      <section className={`today-hero card mood-${heroMood(today, td.getMonth(), garden.site.lat)}`}>
        <div className="hero-main">
          <div className="muted small">{td.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} · {garden.site.name}</div>
          <h1>{urgent ? `${urgent} thing${urgent > 1 ? 's' : ''} need${urgent > 1 ? '' : 's'} you today` : visible.length ? 'Nothing urgent today' : 'All caught up'}</h1>
          {today && (
            <div className="hero-wx">
              <span className="hero-wx-icon" aria-hidden="true">{wc?.[1]}</span>
              <span><b>{wc?.[0] ?? 'Today'}</b> · {cToF(today.tMaxC).toFixed(0)}° / {cToF(today.tMinC).toFixed(0)}°F
                {today.precipProb != null && today.precipProb >= 20 && <> · {today.precipProb}% rain{today.precipMm >= 1 ? ` (${mmToIn(today.precipMm).toFixed(2)}")` : ''}</>}
                {st.sunrise && st.sunset && <span className="muted"> · sun <span className="nowrap">{fmtTime(st.sunrise.getTime(), weather.timezone)}–{fmtTime(st.sunset.getTime(), weather.timezone)}</span></span>}
              </span>
            </div>
          )}
        </div>
        {next.length > 0 && (
          <button className="wx-strip" onClick={() => setTab('forecast')} title="Open the 16-day forecast">
            {next.map((d) => {
              const c = WEATHER_CODES[d.weatherCode ?? -1];
              return (
                <span key={d.date} className={`wx-day ${d.tMinC <= 0 ? 'frost' : ''}`}>
                  <span className="wx-name">{fmtDate(d.date, { weekday: 'short' })}</span>
                  <span className="wx-icon" aria-hidden="true">{c?.[1]}</span>
                  <span className="tabular"><b>{cToF(d.tMaxC).toFixed(0)}°</b> <span className="muted">{cToF(d.tMinC).toFixed(0)}°</span></span>
                  <span className="wx-rain tabular">{(d.precipProb ?? 0) >= 30 ? `${d.precipProb}%` : ' '}</span>
                </span>
              );
            })}
          </button>
        )}
      </section>

      <SeasonStrip todayIso={todayIso} />

      <div className="today-layout">
        <div className="agenda">
          {weatherError && !liveWeather && (
            <section className="card row gap wrap">
              <Status tone="warning">Couldn’t load the weather ({weatherError}). Frost, heat, watering and disease alerts are paused; the tasks below still apply.</Status>
              <button className="small" onClick={refreshWeather}>Try again</button>
            </section>
          )}
          <SetupCard />
          {err && <Status tone="critical">{err}</Status>}
          {GROUPS.map((g) => {
            const list = visible.filter((i) => g.match(i.priority));
            if (!list.length) return null;
            return (
              <section key={g.label} className="card">
                <h3>{g.label} <span className="count-pill">{list.length}</span></h3>
                <ul className="agenda-list">
                  {groupRows(list).map((row) =>
                    row.kind === 'harvest' ? (
                      <HarvestGroup key={`h-${row.bedId}`} bedId={row.bedId} items={row.items} onHarvest={onHarvest} onOpenBed={() => openBed(row.bedId)} onMark={(k, d) => mark(row.items.map((i) => i.id), k, `Ready to pick in ${garden.beds.find((b) => b.id === row.bedId)?.name ?? 'a bed'}`, d)} />
                    ) : (
                      <AgendaRow key={row.it.id} it={row.it} busy={busy === row.it.id} server={server}
                        onMark={(k, d) => mark([row.it.id], k, row.it.title, d)}
                        onWater={(bedId, minutes) => run(row.it.id, async () => { await api.run(bedId, minutes); await refreshIrrigation(); })}
                        onPlanted={(ids) => update((gg) => ({ ...gg, beds: gg.beds.map((b) => ({ ...b, plantings: b.plantings.map((p) => (ids.includes(p.id) && !p.plantedOn ? { ...p, plantedOn: todayIso } : p)) })) }))}
                        onSown={(ids) => update((gg) => ({ ...gg, beds: gg.beds.map((b) => ({ ...b, plantings: b.plantings.map((p) => (ids.includes(p.id) && !p.sownIndoorsOn ? { ...p, sownIndoorsOn: todayIso } : p)) })) }))}
                        onHarvest={onHarvest}
                        onLog={(a) => { addJournal({ kind: a.journalKind, text: a.text, plantId: a.plantId, bedId: a.bedId }); markDone([row.it.id]); }}
                        onOpenBed={(bedId) => openBed(bedId, row.it.category === 'water' ? 'water' : 'beds')}
                      />
                    ),
                  )}
                </ul>
              </section>
            );
          })}
          {/* Nothing due for two weeks: show what the plan has coming, so the page isn't empty all winter. */}
          {!upcoming.length && !visible.some((i) => i.category === 'task') && <NextInPlan steps={nextSteps} onOpen={() => setTab('plan')} />}
          <QuickLog date={todayIso} />
        </div>

        <aside className="side-col">
          <SensorCard {...sensors} />
          <SeedlingsCard />
          <BedCards weather={weather} />
          <ComingUp tasks={upcoming} onOpen={() => setTab('plan')} />
        </aside>
      </div>
    </div>
  );
}

/**
 * Frost dates and how much of the coming season is planned: something to look at on a day with nothing to do.
 * Frost dates drive every planting date, so ones that weren't worked out for this place are flagged here,
 * next to the dates themselves, with the button that estimates them.
 */
function SeasonStrip({ todayIso }: { todayIso: string }) {
  const { garden, setTab, setSelectedBedId, setUrlSeason } = useGarden();
  const frost = useFrostEstimate();
  const stale = frostDatesStale(garden.site);
  const frosts = nextFrosts(garden.site, todayIso);
  const cov = planCoverage(garden, todayIso);
  const unplanned = cov ? cov.beds - cov.bedsPlanned : 0;
  const plan = () => {
    if (!cov) return;
    if (cov.firstUnplannedBedId) setSelectedBedId(cov.firstUnplannedBedId);
    setUrlSeason(cov.year);
    setTab('beds');
  };
  return (
    <section className="season-strip card" aria-label="The season">
      <ul className="strip-frosts">
        {frosts.map((f) => (
          <li key={f.kind} title="The typical date for your location (the forecast check on Today covers late surprises)">
            <Icon name="frost" size={16} />
            <span><b>{f.kind === 'first' ? 'First frost' : 'Last frost'}</b> <span className="muted">~{fmtDate(f.date)}</span> · <span className="tabular">{inWords(f.days)}</span></span>
          </li>
        ))}
      </ul>
      {cov && (
        <div className="strip-plan">
          <Icon name="plan" size={16} />
          {cov.plantings === 0 ? (
            <span>Nothing planned for <b>{cov.year}</b> yet.</span>
          ) : (
            <span><b>{cov.year}</b>: <span className="tabular">{cov.plantings}</span> planting{cov.plantings === 1 ? '' : 's'} in <span className="tabular">{cov.bedsPlanned}</span> of <span className="tabular">{cov.beds}</span> bed{cov.beds === 1 ? '' : 's'}{unplanned === 0 ? ' · every bed has a plan' : ''}</span>
          )}
          {unplanned > 0 && <button className="small" onClick={plan}>{cov.plantings === 0 ? 'Start planning' : `Plan the other ${countWord(unplanned)}`}</button>}
        </div>
      )}
      {frost.msg ? (
        <div className="strip-frostcheck"><Status tone={frost.msg.tone}>{frost.msg.tone === 'good' ? 'Frost dates updated. ' : ''}{frost.msg.text}</Status></div>
      ) : stale ? (
        <div className="strip-frostcheck">
          <Status tone="warning">These frost dates weren’t worked out for your location, and every planting date depends on them.</Status>
          <button className="small primary" disabled={frost.busy} onClick={() => frost.run(garden.site.lat, garden.site.lon)}>{frost.busy ? 'Reading 10 years of local weather…' : 'Estimate from local weather'}</button>
        </div>
      ) : null}
    </section>
  );
}

/** The next few jobs in the plan, for when nothing is due in the next two weeks. */
function NextInPlan({ steps, onOpen }: { steps: PlanStep[]; onOpen: () => void }) {
  if (!steps.length) return null;
  return (
    <section className="card next-plan">
      <h3>Next in the plan</h3>
      <ul className="coming-list">
        {steps.map((st) => (
          <li key={`${st.date}|${st.kind}`}>
            <button className="link-row" onClick={onOpen} title="Open the plan">
              <PlantIcon id={st.plantIds[0]} />
              <span className="grow">{st.label}{st.count > 1 ? <span className="muted"> · {st.count} sq</span> : null}</span>
              <span className="next-when small"><span className="tabular">{fmtDate(st.date)}</span> <span className="muted">· {inWords(st.days)}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Until the yard is set up, the most useful thing on Today is the next setup step. */
function SetupCard() {
  const { garden, openSiteStep } = useGarden();
  const steps = setupSteps(garden);
  const done = steps.filter((s) => s.done).length;
  const sample = hasSampleData(garden);
  if (done === steps.length && !sample) return null;
  const next = steps.find((s) => s.id === firstOpenStep(steps))!;
  return (
    <section className="card setup-card">
      <div className="card-head">
        <h3>{sample ? 'You’re looking at a sample garden' : 'Finish setting up your yard'}</h3>
        <span className="muted small tabular">{done} of {steps.length} steps</span>
      </div>
      <ol className="setup-dots" aria-label="Setup steps">
        {steps.map((s) => (
          <li key={s.id} className={s.done ? 'done' : s.id === next.id ? 'next' : ''}>
            <button onClick={() => openSiteStep(s.id)}>
              <span className="dot" aria-hidden="true">{s.done ? <Icon name="check" size={12} /> : null}</span>
              <span>{s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="small muted">
        {sample
          ? 'Its beds, trees and journal are examples. Find your own address on the aerial photo, trace the lot, and Jardin works out where the sun falls.'
          : next.id === 'beds'
            ? 'Your sun map is ready. Next, place a bed where it gets enough light for what you want to grow.'
            : 'Jardin needs your lot, trees and buildings to know where the sun and shade fall.'}
      </p>
      <div className="row gap wrap">
        <button className="primary with-icon" onClick={() => openSiteStep(sample ? 'yard' : next.id)}>
          {sample ? 'Set up my yard' : `Next: ${next.title}`} <Icon name="arrow" size={16} />
        </button>
      </div>
    </section>
  );
}


type OnMark = (kind: AgendaMark['kind'], days?: number) => void;

/** Done / Snooze / Not this year, in place of a bare Dismiss. `canDone` is off where the item has its own way to finish (Mark planted, Sown today…). */
function MarkActions({ onMark, canDone = true }: { onMark: OnMark; canDone?: boolean }) {
  const [snoozing, setSnoozing] = useState(false);
  return (
    <>
      {canDone && <button className="small link" onClick={() => onMark('done')} title="Hide this for today (a one-off job: for good)">Done</button>}
      {snoozing ? (
        <span className="snooze-choices row gap">
          <button className="small link" onClick={() => setSnoozing(false)} aria-label="Cancel snooze">✕</button>
          {SNOOZE_CHOICES.map((c) => <button key={c.days} className="small chip" onClick={() => onMark('snooze', c.days)}>{c.label}</button>)}
        </span>
      ) : (
        <button className="small link" onClick={() => setSnoozing(true)} title="Hide this until later">Snooze…</button>
      )}
      <button className="small link" onClick={() => onMark('skip')} title="Hide this until next year (a one-off job: for good)">Not this year</button>
    </>
  );
}

/**
 * A finished item (Done, Mark planted, Snooze…) gets a short check-off — a tick, a green wash, then it
 * slides out — before it leaves the list. Skipped when the system asks for reduced motion.
 */
function useCheckOff(): [boolean, (fn: () => void) => void] {
  const [leaving, setLeaving] = useState(false);
  const leave = (fn: () => void) => {
    if (leaving) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return fn();
    setLeaving(true);
    setTimeout(() => {
      fn();
      // If the item is still listed (nothing changed after all), show it again.
      setTimeout(() => setLeaving(false), 400);
    }, 260);
  };
  return [leaving, leave];
}

function HarvestGroup({ bedId, items, onHarvest, onOpenBed, onMark }: {
  bedId: string; items: AgendaItem[];
  onHarvest: (plantingId: string, bedId: string, qty: number, unit: NonNullable<JournalEntry['unit']>) => void;
  onOpenBed: () => void; onMark: OnMark;
}) {
  const { garden } = useGarden();
  const bed = garden.beds.find((b) => b.id === bedId);
  const [leaving, leave] = useCheckOff();
  return (
    <li className={`agenda-item c-harvest ${leaving ? 'leaving' : ''}`}>
      <span className="agenda-icon" aria-hidden="true">🧺</span>
      <div className="grow">
        <div className="agenda-title">Ready to pick in {bed?.name ?? 'a bed'}</div>
        <div className="muted small">Regular picking keeps plants producing. Log what you take to track yields.</div>
        <ul className="harvest-list">
          {items.map((it) => <HarvestLine key={it.id} it={it} onHarvest={onHarvest} />)}
        </ul>
        <div className="row gap wrap agenda-actions">
          <button className="small link" onClick={onOpenBed}>Open bed</button>
          <MarkActions onMark={(k, d) => leave(() => onMark(k, d))} />
        </div>
      </div>
    </li>
  );
}

function HarvestLine({ it, onHarvest }: { it: AgendaItem; onHarvest: (plantingId: string, bedId: string, qty: number, unit: NonNullable<JournalEntry['unit']>) => void }) {
  const a = it.action as Extract<NonNullable<AgendaItem['action']>, { kind: 'harvest' }>;
  const [open, setOpen] = useState(false);
  const [logged, setLogged] = useState(false);
  const [qty, setQty] = useState(1);
  const [unit, setUnit] = useState<NonNullable<JournalEntry['unit']>>('lb');
  // "Harvest Kale in Bed 2" → "Kale"; the detail carries the dates.
  const name = it.title.replace(/^Harvest\s+/, '').replace(/\s+in\s+.*$/, '');
  const when = it.detail?.split('. ')[0];
  return (
    <li>
      {it.plantId ? <PlantIcon className="hl-icon" id={it.plantId} /> : <span className="hl-icon" aria-hidden="true">{it.icon}</span>}
      <span className="grow"><b>{name}</b> <span className="muted small">{when}</span></span>
      {logged ? <Status tone="good">Logged</Status> : !open ? (
        <button className="small" onClick={() => setOpen(true)}>Log…</button>
      ) : (
        <span className="row gap">
          <NumberInput value={qty} min={0} step={0.25} onChange={setQty} />
          <select value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} aria-label="Unit">
            {(['lb', 'oz', 'kg', 'g', 'count', 'bunch'] as const).map((u) => <option key={u}>{u}</option>)}
          </select>
          <button className="small primary" onClick={() => { onHarvest(a.plantingId, a.bedId, qty, unit); setLogged(true); }}>Save</button>
        </span>
      )}
    </li>
  );
}

function AgendaRow({ it, busy, server, onMark, onWater, onPlanted, onSown, onHarvest, onLog, onOpenBed }: {
  it: AgendaItem; busy: boolean; server: boolean;
  onMark: OnMark; onWater: (bedId: string, minutes: number) => void; onPlanted: (ids: string[]) => void; onSown: (ids: string[]) => void;
  onHarvest: (plantingId: string, bedId: string, qty: number, unit: NonNullable<JournalEntry['unit']>) => void;
  onLog: (a: Extract<NonNullable<AgendaItem['action']>, { kind: 'log' }>) => void; onOpenBed: (bedId: string) => void;
}) {
  const [qty, setQty] = useState(1);
  const [unit, setUnit] = useState<NonNullable<JournalEntry['unit']>>('lb');
  const [logged, setLogged] = useState(false);
  const [open, setOpen] = useState(false);
  const [leaving, leave] = useCheckOff();
  const a = it.action;
  return (
    <li className={`agenda-item p${it.priority} c-${it.category} ${leaving ? 'leaving' : ''}`}>
      {it.plantId ? <PlantIcon className="agenda-icon" id={it.plantId} /> : <span className="agenda-icon" aria-hidden="true">{it.icon}</span>}
      <div className="grow">
        <div className="agenda-title">{it.priority === 0 && <Status tone="critical">Urgent</Status>}{it.title}</div>
        {it.detail && <div className="muted small">{it.detail}</div>}
        <div className="row gap wrap agenda-actions">
          {a?.kind === 'water' && <button className="primary small" disabled={!server || busy} onClick={() => onWater(a.bedId, a.minutes)}>{busy ? 'Starting…' : `Water ${a.minutes} min`}</button>}
          {a?.kind === 'planted' && <button className="primary small" onClick={() => leave(() => onPlanted(a.plantingIds))}>Mark planted</button>}
          {a?.kind === 'sown-indoors' && <button className="primary small" onClick={() => leave(() => onSown(a.plantingIds))}>Sown today</button>}
          {a?.kind === 'harvest' && (logged ? <Status tone="good">Logged</Status> : !open ? (
            <button className="small" onClick={() => setOpen(true)}>Log harvest…</button>
          ) : (
            <span className="row gap">
              <NumberInput value={qty} min={0} step={0.25} onChange={setQty} />
              <select value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} aria-label="Unit">
                {(['lb', 'oz', 'kg', 'g', 'count', 'bunch'] as const).map((u) => <option key={u}>{u}</option>)}
              </select>
              <button className="small primary" onClick={() => { onHarvest(a.plantingId, a.bedId, qty, unit); setLogged(true); }}>Save</button>
            </span>
          ))}
          {a?.kind === 'log' && <button className="small" onClick={() => leave(() => onLog(a))}>Done</button>}
          {it.bedId && <button className="small link" onClick={() => onOpenBed(it.bedId!)}>Open bed</button>}
          <MarkActions onMark={(k, d) => leave(() => onMark(k, d))} canDone={a?.kind !== 'planted' && a?.kind !== 'sown-indoors' && a?.kind !== 'log'} />
        </div>
      </div>
    </li>
  );
}

/** The next two weeks of scheduled jobs that aren't on the agenda yet, grouped by day. */
function ComingUp({ tasks, onOpen }: { tasks: Task[]; onOpen: () => void }) {
  if (!tasks.length) return null;
  const byDay = new Map<string, Task[]>();
  for (const t of tasks) {
    if (!byDay.has(t.date)) byDay.set(t.date, []);
    byDay.get(t.date)!.push(t);
  }
  return (
    <section className="card coming-up">
      <h3>Coming up</h3>
      <p className="muted small">The next two weeks, after what’s on the list today.</p>
      {[...byDay].map(([date, list]) => (
        <div key={date} className="coming-day">
          <div className="small coming-date">{fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
          <ul className="coming-list">
            {list.map((t) => (
              <li key={`${t.kind}|${t.bedId}|${t.plantId}`}>
                <button className="link-row" onClick={onOpen} title="Open the plan">
                  <PlantIcon id={t.plantId} />
                  <span className="grow">{t.kind === 'harvest' ? `Harvest window opens: ${t.title.replace(/^Harvest /, '')}` : t.title}{t.plantingIds.length > 1 ? <span className="muted"> · {t.plantingIds.length} sq</span> : null}</span>
                  <span className={`task-kind k-${t.kind}`}>{TASK_LABEL[t.kind]}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function BedCards({ weather }: { weather: WeatherBundle }) {
  const { garden, irrigation, readings, setSelectedBedId, setTab, openSiteStep } = useGarden();
  if (!garden.beds.length) {
    return (
      <section className="card">
        <h3>Your beds</h3>
        <p className="small muted">No beds yet. Once you add one, its crops and soil water show here.</p>
        <div className="row gap wrap">
          <button onClick={() => openSiteStep('beds')}>Find a sunny spot</button>
          <button className="link small" onClick={() => setTab('beds')}>Add a bed directly</button>
        </div>
      </section>
    );
  }
  const now = parseIso(weather.today);
  const withCrops = garden.beds.map((bed) => {
    const occ = occupancyAt(bed, garden.site, now);
    return { bed, occ, growing: [...new Set(occ.filter(Boolean).map((id) => bed.plantings.find((p) => p.id === id)!.plantId))] };
  });
  const empty = withCrops.filter((x) => !x.growing.length);
  return (
    <>
      <h2 className="side-title">Beds</h2>
      {withCrops.filter((x) => x.growing.length).map(({ bed, occ, growing }) => {
        const ev = evaluateBed(bed, weather, irrigation?.events ?? [], readings[bed.id]);
        const day = ev.sim.days.find((d) => d.date === weather.today);
        // No weather → no model day; fall back to the live sensor, else show no meter rather than "0%".
        const avail = day?.available ?? (ev.sensorFraction != null ? Math.min(1, ev.sensorFraction) : null);
        return (
          <button key={bed.id} className="card bed-card" onClick={() => { setSelectedBedId(bed.id); setTab('beds'); }}>
            <div className="row between"><b>{bed.name}</b><span className="muted small tabular">{bed.widthFt}×{bed.lengthFt} ft · {occ.filter(Boolean).length}/{occ.length} sq in use</span></div>
            <div className="bed-card-icons" aria-label="Growing now">{growing.map((id) => <span key={id} title={PLANT_BY_ID[id].name}><PlantIcon id={id} /></span>)}</div>
            {avail != null && (
              <>
                <div className="row between small"><span>Soil water</span><span className="tabular">{Math.round(avail * 100)}%{ev.sensorFraction != null ? ' · sensor' : ''}</span></div>
                <Meter value={avail} tone={avail < 0.5 ? 'critical' : avail < 0.65 ? 'warning' : 'good'} label={`${bed.name} soil water`} />
              </>
            )}
          </button>
        );
      })}
      {empty.length > 0 && (
        <section className="card empty-beds">
          <span className="muted small">{empty.length === garden.beds.length ? 'Nothing in the ground right now' : 'Empty right now'}</span>
          <div className="chips">
            {empty.map(({ bed }) => (
              <button key={bed.id} className="chip" onClick={() => { setSelectedBedId(bed.id); setTab('beds'); }}>{bed.name} <span className="muted">{bed.widthFt}×{bed.lengthFt}</span></button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function QuickLog({ date }: { date: string }) {
  const { garden, update, setTab } = useGarden();
  // The type used last (never a harvest here: that needs an amount, see the Journal).
  const [kind, setKind] = useState<JournalEntry['kind']>(() => defaultJournalKind(garden, date, loadLastKind(), false));
  const [bedId, setBedId] = useState('');
  const [text, setText] = useState('');
  // One line until it is used: the type and bed pickers and the recent notes appear once the box has focus,
  // and fold away again when focus leaves with nothing typed. The input itself never moves.
  const [open, setOpen] = useState(false);
  const recent = [...garden.journal].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  return (
    <section className={`card quicknote ${open ? 'open' : 'idle'}`} aria-label="Quick note"
      onFocus={() => setOpen(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !text.trim()) setOpen(false); }}>
      <form className="quicklog" onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        update((g) => ({ ...g, journal: [...g.journal, { id: uid('j'), date, kind, bedId: bedId || undefined, text: text.trim() }] }));
        setText('');
      }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={open ? 'Aphids on kale, ladybugs arrived, mulched paths…' : '+ Jot a garden note, sighting or amendment…'} aria-label="Quick note" />
        {open && (
          <>
            <select value={kind} onChange={(e) => { const k = e.target.value as JournalEntry['kind']; saveLastKind(k); setKind(k); }} aria-label="Entry type">
              {JOURNAL_KINDS.filter((k) => k.id !== 'harvest').map((k) => <option key={k.id} value={k.id}>{k.icon} {k.label}</option>)}
            </select>
            <select value={bedId} onChange={(e) => setBedId(e.target.value)} aria-label="Bed">
              <option value="">Whole garden</option>
              {garden.beds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <button type="submit" className="primary" disabled={!text.trim()}>Add</button>
          </>
        )}
      </form>
      {open && recent.length > 0 && (
        <>
          <ul className="journal-mini">
            {recent.map((e) => (
              <li key={e.id}><span className="muted small tabular">{fmtDate(e.date)}</span> {JOURNAL_KINDS.find((k) => k.id === e.kind)?.icon} {e.kind === 'harvest' ? `${e.qty} ${e.unit} ${PLANT_BY_ID[e.plantId ?? '']?.name ?? ''}` : e.text}</li>
            ))}
          </ul>
          <button className="link small" onClick={() => setTab('journal')}>Open journal</button>
        </>
      )}
    </section>
  );
}
