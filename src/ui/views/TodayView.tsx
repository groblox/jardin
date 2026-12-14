import { useMemo, useState } from 'react';
import type { AgendaMark, JournalEntry, LinkedSensor, WeatherBundle } from '../../core/types.ts';
import { useGarden } from '../store.tsx';
import { api } from '../api.ts';
import { buildAgenda, upcomingTasks, type AgendaItem } from '../../core/today.ts';
import { TASK_LABEL, type Task } from '../../core/tasks.ts';
import { SNOOZE_CHOICES, addMarks, applyMarks, makeMark, markMessage } from '../../core/agendamarks.ts';
import { inWords, nextFrosts, nextInPlan, planCoverage, type PlanStep } from '../../core/seasonstrip.ts';
import { evaluateBed } from '../../core/water.ts';
import { occupancyAt } from '../../core/succession.ts';
import { PLANT_BY_ID } from '../../core/plants.ts';
import { WEATHER_CODES, frostDatesStale } from '../../core/weather.ts';
import { sunTimes } from '../../core/solar.ts';
import { heroMood } from '../../core/heromood.ts';
import { firstOpenStep, hasSampleData, setupSteps } from '../../core/setup.ts';
import { sensorEntityIds } from '../../core/sensors.ts';
import { cToF, fmtDate, isoDate, mmToIn, parseIso, uid } from '../../core/util.ts';
import { fmtTime } from '../format.ts';
import { JOURNAL_KINDS, defaultJournalKind } from '../../core/journal.ts';
import { loadLastKind, saveLastKind } from '../prefs.ts';
import { useFrostEstimate } from '../frost.ts';
import { Meter } from '../components/Chart.tsx';
import { NumberInput, Status } from '../components/Field.tsx';
import { Icon } from '../components/Icon.tsx';
import { ActionMenu, type ActionMenuEntry } from '../components/Overlay.tsx';
import { describeLinkedSensor, plainValues, useSensorValues, type SensorReading } from '../sensors.tsx';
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

/** Compact relative span for the 1-line Season bar ("4 mo", "3 wk", "5 d", "today"). */
function shortSpan(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days < 14) return `${days} d`;
  if (days < 56) return `${Math.round(days / 7)} wk`;
  return `${Math.round(days / 30)} mo`;
}

/** Trim generic instructional filler from inline agenda details while keeping dates & facts. */
function conciseDetail(detail?: string): string | undefined {
  if (!detail) return undefined;
  const cleaned = detail.replace(/\s*Regular picking keeps plants producing\.?/i, '').trim();
  return cleaned || undefined;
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
          <div className="muted small">{td.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · {garden.site.name}</div>
          <h1>{urgent ? `${urgent} thing${urgent > 1 ? 's' : ''} need${urgent > 1 ? '' : 's'} you today` : visible.length ? 'Nothing urgent today' : 'All caught up'}</h1>
          {today && (
            <div className="hero-wx">
              <span className="hero-wx-icon" aria-hidden="true">{wc?.[1]}</span>
              <span><b>{wc?.[0] ?? 'Today'}</b> · <span className="tabular">{cToF(today.tMaxC).toFixed(0)}°/{cToF(today.tMinC).toFixed(0)}°F</span>
                {today.precipProb != null && today.precipProb >= 20 && <> · <span className="tabular">{today.precipProb}%</span>{today.precipMm >= 1 ? ` (${mmToIn(today.precipMm).toFixed(2)}")` : ''}</>}
                {st.sunrise && st.sunset && <span className="muted"> · <span className="nowrap">{fmtTime(st.sunrise.getTime(), weather.timezone)}–{fmtTime(st.sunset.getTime(), weather.timezone)}</span></span>}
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
                  <span className="wx-rain tabular">{(d.precipProb ?? 0) >= 30 ? `${d.precipProb}%` : '\u00A0'}</span>
                </span>
              );
            })}
          </button>
        )}
      </section>

      <div className="today-strips">
        <SeasonStrip todayIso={todayIso} />
        <SetupBanner />
      </div>

      <div className="today-layout">
        <div className="agenda">
          {weatherError && !liveWeather && (
            <section className="section row gap wrap">
              <Status tone="warning">Couldn’t load the weather ({weatherError}). Frost, heat, watering and disease alerts are paused; tasks below still apply.</Status>
              <button className="small" onClick={refreshWeather}>Try again</button>
            </section>
          )}
          {err && <Status tone="critical">{err}</Status>}
          {GROUPS.map((g) => {
            const list = visible.filter((i) => g.match(i.priority));
            if (!list.length) return null;
            return (
              <section key={g.label} className="section">
                <div className="section-head">
                  <h3>{g.label} <span className="count-muted tabular">{list.length}</span></h3>
                </div>
                <ul className="agenda-list hairline-list">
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
          <BedsAndSensors weather={weather} sensorValues={sensors.values} sensorError={sensors.error} sensorLoaded={sensors.loaded} />
          <SeedlingsCard />
          <ComingUp tasks={upcoming} onOpen={() => setTab('plan')} />
        </aside>
      </div>
    </div>
  );
}

/**
 * Compact 1-line hairline summary of the next frost date and season plan coverage.
 * Expands automatically only when frost dates are stale and need estimation.
 */
function SeasonStrip({ todayIso }: { todayIso: string }) {
  const { garden, setTab, setSelectedBedId, setUrlSeason } = useGarden();
  const frost = useFrostEstimate();
  const stale = frostDatesStale(garden.site);
  const frosts = nextFrosts(garden.site, todayIso);
  const nextFrost = frosts[0];
  const cov = planCoverage(garden, todayIso);
  const unplanned = cov ? cov.beds - cov.bedsPlanned : 0;
  const plan = () => {
    if (!cov) return;
    if (cov.firstUnplannedBedId) setSelectedBedId(cov.firstUnplannedBedId);
    setUrlSeason(cov.year);
    setTab('beds');
  };
  const frostTitle = frosts.map((f) => `${f.kind === 'first' ? 'First' : 'Last'} frost ~${fmtDate(f.date)} (${inWords(f.days)})`).join(' · ');
  return (
    <section className="season-bar" aria-label="The season">
      <div className="season-bar-row">
        <span className="season-bar-text small" title={frostTitle}>
          {nextFrost && (
            <>
              <span className="season-bar-item">
                <b>{nextFrost.kind === 'first' ? 'First frost' : 'Last frost'}</b> ~{fmtDate(nextFrost.date)} <span className="muted tabular">({shortSpan(nextFrost.days)})</span>
              </span>
              {frosts[1] && (
                <span className="season-bar-second muted"> · {frosts[1].kind === 'first' ? 'First' : 'Last'} ~{fmtDate(frosts[1].date)}</span>
              )}
            </>
          )}
          {cov && (
            <>
              {nextFrost && <span className="muted"> · </span>}
              {cov.plantings === 0 ? (
                <span><b>{cov.year}</b>: nothing planned</span>
              ) : (
                <span><b>{cov.year}</b>: <span className="tabular">{cov.plantings}</span><span className="season-bar-word"> planting{cov.plantings === 1 ? '' : 's'}</span> in <span className="tabular">{cov.bedsPlanned}/{cov.beds}</span> bed{cov.beds === 1 ? '' : 's'}</span>
              )}
            </>
          )}
        </span>
        {cov && unplanned > 0 && (
          <button className="link small season-bar-cta" onClick={plan}>
            {cov.plantings === 0 ? 'Plan' : 'Plan'} →
          </button>
        )}
      </div>
      {frost.msg ? (
        <div className="strip-frostcheck"><Status tone={frost.msg.tone}>{frost.msg.tone === 'good' ? 'Frost dates updated. ' : ''}{frost.msg.text}</Status></div>
      ) : stale ? (
        <div className="strip-frostcheck">
          <Status tone="warning">Frost dates aren’t set for this location yet.</Status>
          <button className="small primary" disabled={frost.busy} onClick={() => frost.run(garden.site.lat, garden.site.lon)}>{frost.busy ? 'Reading 10 years of weather…' : 'Estimate from local weather'}</button>
        </div>
      ) : null}
    </section>
  );
}

/** The next few jobs in the plan, for when nothing is due in the next two weeks. */
function NextInPlan({ steps, onOpen }: { steps: PlanStep[]; onOpen: () => void }) {
  if (!steps.length) return null;
  return (
    <section className="section next-plan">
      <div className="section-head">
        <h3>Next in the plan</h3>
        <button className="link small" onClick={onOpen}>Full plan</button>
      </div>
      <ul className="coming-list hairline-list">
        {steps.map((st) => (
          <li key={`${st.date}|${st.kind}`}>
            <button className="link-row" onClick={onOpen} title="Open the plan">
              <PlantIcon id={st.plantIds[0]} />
              <span className="grow">{st.label}{st.count > 1 ? <span className="muted"> · {st.count} sq</span> : null}</span>
              <span className="next-when small"><span className="tabular">{fmtDate(st.date)}</span> <span className="muted">· {shortSpan(st.days)}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Slim 1-line setup banner; opens Site & sun directly or expands to reveal all 5 steps. */
function SetupBanner() {
  const { garden, openSiteStep } = useGarden();
  const [expanded, setExpanded] = useState(false);
  const steps = setupSteps(garden);
  const done = steps.filter((s) => s.done).length;
  const sample = hasSampleData(garden);
  if (done === steps.length && !sample) return null;
  const next = steps.find((s) => s.id === firstOpenStep(steps))!;
  return (
    <section className={`setup-banner ${expanded ? 'open' : ''}`} aria-label="Yard setup">
      <div className="setup-banner-row">
        <button className="setup-banner-main" onClick={() => openSiteStep(sample ? 'yard' : next.id)}>
          <span className="setup-banner-label">
            <b>{sample ? 'Sample garden' : 'Finish setup'}</b>
            <span className="muted"> · {sample ? 'Set up my yard' : `Next: ${next.title}`} </span>
            <span className="muted tabular">({done}/{steps.length})</span>
          </span>
          <Icon name="arrow" size={15} />
        </button>
        <button
          type="button"
          className="link small setup-banner-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'Hide' : 'Steps'}
        </button>
      </div>
      {expanded && (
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
      )}
    </section>
  );
}

type OnMark = (kind: AgendaMark['kind'], days?: number) => void;

function buildOverflowItems({
  bedId,
  onOpenBed,
  onMark,
  includeDone,
}: {
  bedId?: string;
  onOpenBed?: () => void;
  onMark: OnMark;
  includeDone: boolean;
}): ActionMenuEntry[] {
  const items: ActionMenuEntry[] = [];
  if (bedId && onOpenBed) items.push({ id: 'open-bed', label: 'Open bed', onSelect: onOpenBed });
  if (includeDone) items.push({ id: 'done', label: 'Done', onSelect: () => onMark('done'), title: 'Hide this for today' });
  items.push({
    kind: 'chips',
    id: 'snooze',
    label: 'Snooze',
    choices: SNOOZE_CHOICES.map((c) => ({ id: `snooze-${c.days}`, label: c.label, onSelect: () => onMark('snooze', c.days) })),
  });
  items.push({ kind: 'divider', id: 'div-skip' });
  items.push({ id: 'skip', label: 'Not this year', onSelect: () => onMark('skip'), title: 'Hide this until next year' });
  return items;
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
  const menuItems = buildOverflowItems({
    bedId,
    onOpenBed,
    onMark: (k, d) => leave(() => onMark(k, d)),
    includeDone: true,
  });
  return (
    <li className={`agenda-item c-harvest ${leaving ? 'leaving' : ''}`}>
      <span className="agenda-icon" aria-hidden="true">🧺</span>
      <div className="grow">
        <div className="agenda-head">
          <div className="agenda-title grow">Ready to pick in {bed?.name ?? 'a bed'}</div>
          <ActionMenu label={`More actions for Ready to pick in ${bed?.name ?? 'bed'}`} items={menuItems} />
        </div>
        <ul className="harvest-list">
          {items.map((it) => <HarvestLine key={it.id} it={it} onHarvest={onHarvest} />)}
        </ul>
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
  const detail = conciseDetail(it.detail);
  const hasDedicatedPrimary = a?.kind === 'water' || a?.kind === 'planted' || a?.kind === 'sown-indoors' || a?.kind === 'harvest' || a?.kind === 'log';
  const menuItems = buildOverflowItems({
    bedId: it.bedId,
    onOpenBed: it.bedId ? () => onOpenBed(it.bedId!) : undefined,
    onMark: (k, d) => leave(() => onMark(k, d)),
    includeDone: a?.kind === 'water' || a?.kind === 'harvest',
  });
  return (
    <li className={`agenda-item p${it.priority} c-${it.category} ${leaving ? 'leaving' : ''}`}>
      {it.plantId ? <PlantIcon className="agenda-icon" id={it.plantId} /> : <span className="agenda-icon" aria-hidden="true">{it.icon}</span>}
      <div className="grow">
        <div className="agenda-row-main">
          <div className="grow">
            <div className="agenda-title">{it.priority === 0 && <Status tone="critical">Urgent</Status>}{it.title}</div>
            {detail && <div className="muted small">{detail}</div>}
          </div>
          <div className="agenda-cta">
            {a?.kind === 'water' && <button className="primary small" disabled={!server || busy} onClick={() => onWater(a.bedId, a.minutes)}>{busy ? 'Starting…' : `Water ${a.minutes} min`}</button>}
            {a?.kind === 'planted' && <button className="primary small" onClick={() => leave(() => onPlanted(a.plantingIds))}>Mark planted</button>}
            {a?.kind === 'sown-indoors' && <button className="primary small" onClick={() => leave(() => onSown(a.plantingIds))}>Sown today</button>}
            {a?.kind === 'harvest' && (logged ? <Status tone="good">Logged</Status> : !open ? (
              <button className="small" onClick={() => setOpen(true)}>Log…</button>
            ) : null)}
            {a?.kind === 'log' && <button className="small" onClick={() => leave(() => onLog(a))}>Done</button>}
            {!hasDedicatedPrimary && <button className="small" onClick={() => leave(() => onMark('done'))}>Done</button>}
            <ActionMenu label={`More actions for ${it.title}`} items={menuItems} />
          </div>
        </div>
        {a?.kind === 'harvest' && open && !logged && (
          <div className="row gap wrap agenda-inline-form">
            <NumberInput value={qty} min={0} step={0.25} onChange={setQty} />
            <select value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} aria-label="Unit">
              {(['lb', 'oz', 'kg', 'g', 'count', 'bunch'] as const).map((u) => <option key={u}>{u}</option>)}
            </select>
            <button className="small primary" onClick={() => { onHarvest(a.plantingId, a.bedId, qty, unit); setLogged(true); }}>Save</button>
            <button className="small link" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        )}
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
  const body = [...byDay].map(([date, list]) => (
    <div key={date} className="coming-day">
      <div className="small coming-date">{fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
      <ul className="coming-list">
        {list.map((t) => (
          <li key={`${t.kind}|${t.bedId}|${t.plantId}`}>
            <button className="link-row" onClick={onOpen} title="Open the plan">
              <PlantIcon id={t.plantId} />
              <span className="grow">{t.kind === 'harvest' ? `Harvest opens: ${t.title.replace(/^Harvest /, '')}` : t.title}{t.plantingIds.length > 1 ? <span className="muted"> · {t.plantingIds.length} sq</span> : null}</span>
              <span className="muted small">{TASK_LABEL[t.kind]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  ));
  if (tasks.length > 2) {
    return (
      <details className="hairline-disclosure coming-up">
        <summary>
          <span>Coming up</span>
          <span className="muted small tabular">Next 2 weeks · {tasks.length} tasks</span>
        </summary>
        <div className="hd-body">{body}</div>
      </details>
    );
  }
  return (
    <section className="section coming-up">
      <div className="section-head"><h3>Coming up</h3></div>
      {body}
    </section>
  );
}

/** Unified Beds & sensors hairline section: folds each bed's linked moisture sensor into its bed row to eliminate duplication. */
function BedsAndSensors({
  weather,
  sensorValues,
  sensorError,
  sensorLoaded,
}: {
  weather: WeatherBundle;
  sensorValues: Record<string, SensorReading>;
  sensorError: string | null;
  sensorLoaded: boolean;
}) {
  const { garden, irrigation, readings, server, setSelectedBedId, setTab, openSiteStep } = useGarden();
  const linked = garden.sensors ?? [];
  const nowTs = Date.now();
  const judge = sensorLoaded && !sensorError;
  const noReadings = !!sensorError && linked.length > 0 && sensorEntityIds(linked).every((id) => sensorValues[id]?.value == null);

  // Map each linked sensor to its matching bed (by moisture entity) so soil probes aren't repeated in two boxes.
  const usedSensorIds = new Set<string>();
  const bedSensorMap = new Map<string, LinkedSensor>();
  for (const bed of garden.beds) {
    if (!bed.irrigation.moistureEntity) continue;
    const match = linked.find((s) => s.moisture === bed.irrigation.moistureEntity);
    if (match) {
      bedSensorMap.set(bed.id, match);
      usedSensorIds.add(match.id);
    }
  }
  const extraSensors = linked.filter((s) => !usedSensorIds.has(s.id));

  if (!garden.beds.length && !linked.length) {
    return (
      <section className="section">
        <div className="section-head"><h3>Beds</h3></div>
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
  const activeBeds = withCrops.filter((x) => x.growing.length > 0);
  const emptyBeds = withCrops.filter((x) => x.growing.length === 0);

  return (
    <section className="section beds-sensors">
      <div className="section-head">
        <h3>{linked.length > 0 ? 'Beds & sensors' : 'Beds'}</h3>
        {(server || linked.length > 0) && <button className="link small" onClick={() => setTab('settings')}>Manage</button>}
      </div>
      {sensorError && <Status tone="warning">Couldn’t read Home Assistant: {sensorError}</Status>}
      {noReadings && <p className="muted small">{linked.length} linked sensor{linked.length > 1 ? 's' : ''} will show once Home Assistant answers.</p>}

      <ul className="hairline-list bs-list">
        {activeBeds.map(({ bed, occ, growing }) => {
          const ev = evaluateBed(bed, weather, irrigation?.events ?? [], readings[bed.id]);
          const day = ev.sim.days.find((d) => d.date === weather.today);
          const avail = day?.available ?? (ev.sensorFraction != null ? Math.min(1, ev.sensorFraction) : null);
          const refill = ev.sim.taw > 0 ? 1 - ev.sim.raw / ev.sim.taw : undefined;
          const tone = ev.rec.action === 'water-now' ? 'critical' : ev.rec.action === 'water-soon' ? 'warning' : ev.rec.action === 'rain-expected' ? 'info' : 'good';
          const linkedSensor = bedSensorMap.get(bed.id);
          const sd = linkedSensor && !noReadings ? describeLinkedSensor(garden, linkedSensor, sensorValues, judge, nowTs) : null;
          return (
            <li key={bed.id} className="bs-row">
              <button className="bs-bed-btn" onClick={() => { setSelectedBedId(bed.id); setTab('beds'); }}>
                <div className="row between gap">
                  <span><b>{bed.name}</b> <span className="muted small tabular">{bed.widthFt}×{bed.lengthFt} · {occ.filter(Boolean).length}/{occ.length}</span></span>
                  {avail != null && (
                    <span className="small tabular">
                      <b>{Math.round(avail * 100)}%</b>
                      {sd?.moistureText ? <span className={`muted ${sd.moistureStale ? 'sn-stale' : ''}`}> · probe {sd.moistureText}</span> : ev.sensorFraction != null ? <span className="muted"> · sensor</span> : null}
                    </span>
                  )}
                </div>
                <div className="bs-bed-meta">
                  <span className="bed-card-icons" aria-label="Growing now">{growing.map((id) => <span key={id} title={PLANT_BY_ID[id].name}><PlantIcon id={id} /></span>)}</span>
                  {avail != null && (
                    <span className="bs-meter-wrap">
                      <Meter value={avail} tone={tone} refMark={refill} label={`${bed.name} soil water`} />
                    </span>
                  )}
                </div>
              </button>
              {sd && sd.problems.length > 0 && (
                <div className="sn-problem small">
                  {sd.problems.map((p) => <span key={p.id} className="block">{p.text}</span>)}
                  <button className="link small" onClick={() => setTab('settings')}>Check in Settings</button>
                </div>
              )}
            </li>
          );
        })}

        {emptyBeds.map(({ bed }) => {
          const linkedSensor = bedSensorMap.get(bed.id);
          const sd = linkedSensor && !noReadings ? describeLinkedSensor(garden, linkedSensor, sensorValues, judge, nowTs) : null;
          return (
            <li key={bed.id} className="bs-row bs-empty-row">
              <button className="bs-bed-btn" onClick={() => { setSelectedBedId(bed.id); setTab('beds'); }}>
                <div className="row between gap">
                  <span><b>{bed.name}</b> <span className="muted small tabular">{bed.widthFt}×{bed.lengthFt} · empty</span></span>
                  {sd?.moistureText && (
                    <span className={`small tabular muted ${sd.moistureStale ? 'sn-stale' : ''}`}>probe {sd.moistureText}</span>
                  )}
                </div>
              </button>
              {sd && sd.problems.length > 0 && (
                <div className="sn-problem small">
                  {sd.problems.map((p) => <span key={p.id} className="block">{p.text}</span>)}
                  <button className="link small" onClick={() => setTab('settings')}>Check in Settings</button>
                </div>
              )}
            </li>
          );
        })}

        {!noReadings && extraSensors.map((s) => {
          const sd = describeLinkedSensor(garden, s, sensorValues, judge, nowTs);
          const vals = [
            sd.moistureText && { k: 'm', text: sd.moistureText, stale: sd.moistureStale },
            sd.tempText && { k: 't', text: sd.tempText, stale: sd.tempStale },
            sd.humidityText && { k: 'h', text: sd.humidityText, stale: sd.humidityStale },
          ].filter(Boolean) as { k: string; text: string; stale: boolean }[];
          return (
            <li key={s.id} className={`bs-row bs-sensor-row ${sd.dry ? 'dry' : ''}`}>
              <div className="row between gap">
                <span className="sn-name small">{s.name}</span>
                <span className="sn-vals tabular small">
                  {vals.map((v) => <span key={v.k} className={v.stale ? 'sn-stale' : undefined}>{v.text}</span>)}
                </span>
              </div>
              {sd.problems.length > 0 && (
                <div className="sn-problem small">
                  {sd.problems.map((p) => <span key={p.id} className="block">{p.text}</span>)}
                  <button className="link small" onClick={() => setTab('settings')}>Check in Settings</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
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
    <section className={`section quicknote ${open ? 'open' : 'idle'}`} aria-label="Quick note"
      onFocus={() => setOpen(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !text.trim()) setOpen(false); }}>
      <form className="quicklog" onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        update((g) => ({ ...g, journal: [...g.journal, { id: uid('j'), date, kind, bedId: bedId || undefined, text: text.trim() }] }));
        setText('');
      }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={open ? 'Aphids on kale, ladybugs arrived, mulched paths…' : '+ Jot a garden note…'} aria-label="Quick note" />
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
