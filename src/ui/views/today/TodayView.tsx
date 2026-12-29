// The first page: what the garden needs today.
import { SeasonStrip, SetupBanner } from './SeasonStrip.tsx';
import { HarvestGroup, AgendaRow } from './AgendaRow.tsx';
import { NextInPlan, ComingUp } from './ComingUp.tsx';
import { QuickLog } from './QuickLog.tsx';
import { BedsAndSensors } from './BedsAndSensors.tsx';
import { useMemo, useState } from 'react';
import type { AgendaMark, JournalEntry, WeatherBundle } from '../../../core/model/types.ts';
import { useGarden } from '../../state/garden.tsx';
import { api } from '../../api.ts';
import { buildAgenda, upcomingTasks, type AgendaItem } from '../../../core/today/today.ts';
import { addMarks, applyMarks, makeMark, markMessage } from '../../../core/today/agendamarks.ts';
import { nextInPlan } from '../../../core/today/seasonstrip.ts';
import { WEATHER_CODES } from '../../../core/weather/weather.ts';
import { sunTimes } from '../../../core/sun/solar.ts';
import { heroMood } from '../../../core/today/heromood.ts';
import { cToF, fmtDate, isoDate, mmToIn, parseIso, uid } from '../../../core/shared/util.ts';
import { fmtTime } from '../../format.ts';
import { Status } from '../../components/Field.tsx';
import { plainValues, useSensorValues } from '../../sensors.tsx';
import { SeedlingsCard } from '../SeedStart.tsx';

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
