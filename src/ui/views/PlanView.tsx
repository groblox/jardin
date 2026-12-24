import { useEffect, useMemo, useState } from 'react';
import { useElementWidth, useMediaQuery } from '../hooks.ts';
import { useGarden } from '../state/garden.tsx';
import { useSeasonLink } from '../state/useSeasonLink.ts';
import { planningYear, plantNow, seasonFor } from '../../core/planning/schedule.ts';
import { agendaSeasons } from '../../core/today/today.ts';
import { gardenTasks, TASK_LABEL, type Task, type TaskKind } from '../../core/planning/tasks.ts';
import { icsCalendar, taskEvents } from '../../core/planning/ics.ts';
import { ganttRange } from '../../core/planning/timeline.ts';
import { sowIndoorsDate, startsIndoors } from '../../core/planning/seedstart.ts';
import { SeedStartCard } from './SeedStart.tsx';
import { SeedsPanel } from './SeedsPanel.tsx';
import { boughtAs } from '../../core/planning/seeds.ts';
import { plantingInterval, seasonToShow } from '../../core/planning/occupancy.ts';
import { plantingWindows } from '../../core/planning/slots.ts';
import { simulateGrowth } from '../../core/crops/growth.ts';
import { seasonYields } from '../../core/planning/journal.ts';
import { PLANT_BY_ID } from '../../core/crops/plants.ts';
import type { JournalEntry } from '../../core/model/types.ts';
import { addDays, fmtDate, isoDate, parseIso, uid } from '../../core/shared/util.ts';
import { Meter } from '../components/Chart.tsx';
import { Status } from '../components/Field.tsx';
import { EmptyState, openAllForPrint, PageHeader, PlanSection, SeasonPicker } from '../components/Page.tsx';
import { ActionMenu, type ActionMenuEntry } from '../components/Overlay.tsx';
import { SimulatePanel } from './SimulateView.tsx';
import { PlantIcon, PlantSvgIcon } from '../components/PlantIcon.tsx';

type Growth = NonNullable<ReturnType<typeof simulateGrowth>>;
/** Plain-language progress instead of a raw percentage (which runs past 100% once picking starts). */
function growthStatus(r: Growth, todayIso: string): { label: string; tone: 'accent' | 'good' | 'warning' } {
  if (r.progress >= 1) {
    if (r.plant.perennial) return { label: 'Established — pick as needed', tone: 'good' };
    const end = r.harvestEndDate ? isoDate(new Date(r.harvestEndDate)) : null;
    if (end && todayIso > end) return { label: 'Past its best — clear soon', tone: 'warning' };
    return { label: 'Ready to harvest', tone: 'good' };
  }
  const pct = `${Math.round(r.progress * 100)}%`;
  const stage = r.stage === 'initial' ? 'Just planted' : r.stage === 'late' ? 'Nearly ready' : 'Growing';
  return { label: `${stage} · ${pct}`, tone: 'accent' };
}

export function PlanView() {
  const { garden, weather, update, setTab, openSiteStep, urlSeason, setUrlSeason, openBedsWithPlant, todayDate: today } = useGarden();
  const isMobile = useMediaQuery('(max-width: 900px)');
  const isCompact = useMediaQuery('(max-width: 700px)');
  const [year, setYear] = useState(() => urlSeason ?? seasonToShow(garden.site, today, garden.beds.flatMap((b) => b.plantings)));
  // The season shown goes into the page address, and a link that names another season moves the view.
  useSeasonLink(year, setYear);
  useEffect(() => {
    let restore: (() => void) | null = null;
    const onBefore = () => {
      restore?.();
      restore = openAllForPrint();
    };
    const onAfter = () => {
      restore?.();
      restore = null;
    };
    window.addEventListener('beforeprint', onBefore);
    window.addEventListener('afterprint', onAfter);
    return () => {
      restore?.();
      window.removeEventListener('beforeprint', onBefore);
      window.removeEventListener('afterprint', onAfter);
    };
  }, []);
  const [showDone, setShowDone] = useState(false);
  const season = seasonFor(garden.site, year);
  const tasks = useMemo(() => gardenTasks(garden, year), [garden, year]);
  const inAgendaSeason = useMemo(() => agendaSeasons(garden, today).includes(year), [garden, today, year]);
  const now = useMemo(() => (inAgendaSeason ? plantNow(garden.site, today, year) : []), [inAgendaSeason, garden.site, today, year]);
  const todayIso = isoDate(today);
  const yields = useMemo(() => seasonYields(garden, year), [garden, year]);
  const journalMaxYear = planningYear(garden.site, today);

  const growing = useMemo(() => {
    // One row per crop × bed × planting date (several squares of the same sowing are one row).
    const rows = new Map<string, { bedName: string; r: NonNullable<ReturnType<typeof simulateGrowth>>; n: number }>();
    for (const bed of garden.beds)
      for (const pl of bed.plantings) {
        if (!pl.plantedOn || pl.removedOn) continue;
        const k = `${bed.id}|${pl.plantId}|${pl.plantedOn}|${pl.method}`;
        const row = rows.get(k);
        if (row) {
          row.n++;
          continue;
        }
        const r = simulateGrowth(pl, weather?.daily ?? [], { today: weather?.today ?? todayIso, sunHours: bed.analysis?.sunHours });
        if (r && r.stage !== 'done') rows.set(k, { bedName: bed.name, r, n: 1 });
      }
    return [...rows.values()];
  }, [garden.beds, weather, todayIso]);

  const visible = tasks.filter((t) => t.kind !== 'start-indoors' && t.kind !== 'harden-off' && (showDone || !t.done) && ((t.endDate ?? t.date) >= todayIso || !t.done));
  // One row per day × kind × bed, listing the crops (the generic how-to text goes in a footnote).
  const byMonth = new Map<string, TaskRow[]>();
  for (const t of visible) {
    const m = t.date.slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    const list = byMonth.get(m)!;
    const k = `${t.date}|${t.endDate ?? ''}|${t.kind}|${t.bedId ?? ''}`;
    const row = list.find((r) => r.key === k);
    if (row) row.tasks.push(t);
    else list.push({ key: k, date: t.date, endDate: t.endDate, kind: t.kind, bedId: t.bedId, tasks: [t] });
  }
  const kinds = new Set(visible.map((t) => t.kind));

  const complete = (t: Task) => {
    if (t.kind === 'transplant' || t.kind === 'direct-sow') {
      update((g) => ({ ...g, beds: g.beds.map((b) => ({ ...b, plantings: b.plantings.map((p) => (t.plantingIds.includes(p.id) && !p.plantedOn ? { ...p, plantedOn: todayIso } : p)) })) }));
    } else if (t.kind === 'side-dress' || t.kind === 'prep') {
      const e: JournalEntry = { id: uid('j'), date: todayIso, kind: t.kind === 'prep' ? 'amend' : 'fertilize', bedId: t.bedId, plantId: t.plantId, text: t.title };
      update((g) => ({ ...g, journal: [...g.journal, e] }));
    }
  };
  const journalDone = (t: Task) => garden.journal.some((e) => e.text === t.title && e.date >= addIso(t.date, -14));
  const planned = garden.beds.some((b) => b.plantings.some((p) => p.season === year));
  // Nothing in this season but a plan in another: the nearest one (a later season first), to link to.
  const otherSeasons = [...new Set(garden.beds.flatMap((b) => b.plantings.filter((p) => PLANT_BY_ID[p.plantId]).map((p) => p.season)))].filter((y) => y !== year);
  const nearestPlan = otherSeasons.sort((a, b) => Math.abs(a - year) - Math.abs(b - year) || b - a)[0];
  // Everything still to do this season (seed starting and hardening off included) as a calendar file.
  const calendarEvents = useMemo(() => taskEvents(garden, tasks.filter((t) => !t.done && !garden.journal.some((e) => e.text === t.title && e.date >= addIso(t.date, -14)))), [garden, tasks]);
  const downloadCalendar = () => {
    const ics = icsCalendar(`${garden.site.name || 'Garden'} ${year}`, calendarEvents, new Date());
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    a.download = `jardin-${year}-tasks.ics`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const plannedBeds = garden.beds.filter((b) => b.plantings.some((p) => p.season === year && PLANT_BY_ID[p.plantId])).length;
  const plannedCrops = new Set(garden.beds.flatMap((b) => b.plantings.filter((p) => p.season === year && PLANT_BY_ID[p.plantId]).map((p) => p.plantId))).size;
  const timelineSummary = `${plannedCrops} crop${plannedCrops === 1 ? '' : 's'} in ${plannedBeds} bed${plannedBeds === 1 ? '' : 's'}`;

  const readyGrowing = growing.filter(({ r }) => r.progress >= 1).length;
  const growingSummary = `${growing.length} in the ground${readyGrowing ? `, ${readyGrowing} ready` : ''}`;

  const monthEntries = [...byMonth];
  const rowDone = (r: TaskRow) => r.tasks.every((t) => t.done || journalDone(t));
  const openTaskCount = monthEntries.reduce((s, [, list]) => s + list.filter((r) => !rowDone(r)).length, 0);
  const firstOpenIdx = monthEntries.findIndex(([, list]) => list.some((r) => !rowDone(r)));
  const tasksSummary = openTaskCount ? `${openTaskCount} open` : 'All done';

  const totalExpectedLb = Math.round(yields.reduce((s, y) => s + (y.expectedLb ?? 0), 0));
  const totalLoggedLb = yields.reduce((s, y) => s + (y.harvestedLb ?? 0), 0);
  const harvestSummary = `~${totalExpectedLb} lb expected${totalLoggedLb > 0 ? ` · ${totalLoggedLb.toFixed(1)} lb logged` : ''}`;

  const handlePrint = () => {
    const restore = openAllForPrint();
    try {
      window.print();
    } finally {
      restore();
    }
  };

  const planMenuItems: ActionMenuEntry[] = [
    ...(planned ? [{ id: 'print', label: 'Print plan', onSelect: handlePrint, title: 'Print the timeline, seed list and tasks' }] : []),
    ...(planned ? [{ id: 'ics', label: 'Add to calendar (.ics)', onSelect: downloadCalendar, disabled: !calendarEvents.length, title: `Download ${calendarEvents.length} open tasks for ${year}` }] : []),
  ];

  return (
    <div className="view plan-view">
      <PageHeader title="Plan"
        sub={<>Last frost <b>{fmtDate(season.lastFrost)}</b> · first frost <b>{fmtDate(season.firstFrost)}</b> · {season.frostFreeDays} days</>}
        actions={<>
          <SeasonPicker year={year} onChange={setYear} label={isMobile ? '' : 'season'} />
          {planMenuItems.length > 0 && <ActionMenu label="Plan actions" items={planMenuItems} className="no-print" />}
        </>} />

      <div className="plan-layout">
        <div>
          {planned ? (
            <PlanSection id="timeline" title="Timeline" summary={timelineSummary} defaultOpen>
              <Gantt year={year} />
            </PlanSection>
          ) : (
            <EmptyState icon="plan" title={`Nothing planned for ${year} yet`}
              actions={garden.beds.length
                ? <>
                  {nearestPlan != null && <button className="primary" onClick={() => setYear(nearestPlan)}>Show the {nearestPlan} plan</button>}
                  <button className={nearestPlan != null ? '' : 'primary'} onClick={() => setTab('beds')}>Plan crops for {year}</button>
                </>
                : <button className="primary" onClick={() => openSiteStep('beds')}>Add your first bed</button>}>
              {nearestPlan != null
                ? <p>Your plan is in <b>{nearestPlan}</b>{otherSeasons.length > 1 ? <> (there are also plantings in {otherSeasons.filter((y) => y !== nearestPlan).sort((a, b) => a - b).join(', ')})</> : null}. Nothing is planted or planned for {year}.</p>
                : <p>Plant crops in your beds and this page fills in: a season timeline, a month-by-month task list (start seeds, harden off, transplant, feed, harvest) and expected yields.</p>}
            </EmptyState>
          )}

          {growing.length > 0 && (
            <PlanSection id="growing" title="Growing now" summary={growingSummary}>
              {isCompact ? (
                <ul className="hairline-list growing-list">
                  {growing.map(({ bedName, r, n }) => {
                    const g = growthStatus(r, weather?.today ?? todayIso);
                    return (
                      <li key={r.planting.id} className="growing-row">
                        <div className="row between gap">
                          <span className="grow"><b><PlantIcon id={r.plant.id} /> {r.plant.name}</b>{n > 1 ? <span className="muted small"> ×{n}</span> : null}</span>
                          <span className="muted small">{bedName}</span>
                        </div>
                        <div className="growing-meta">
                          <span className="growing-meter"><Meter value={Math.min(1, r.progress)} tone={g.tone} label={`${r.plant.name} progress`} /></span>
                          <span className={`small ${g.tone === 'warning' ? 'warn-ink' : 'muted'}`}>{g.label}</span>
                          {r.maturityDate && <span className="muted small tabular">· {fmtDate(r.maturityDate)}</span>}
                        </div>
                        {r.warnings.slice(0, 2).map((w, i) => (
                          <div key={i}><Status tone={w.level === 'bad' ? 'critical' : 'warning'}>{fmtDate(w.date)}: {w.kind}</Status></div>
                        ))}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="table-scroll">
                  <table className="table">
                    <thead><tr><th>Crop</th><th>Bed</th><th>Planted</th><th>Progress</th><th>Ready</th><th>Alerts</th></tr></thead>
                    <tbody>
                      {growing.map(({ bedName, r, n }) => (
                        <tr key={r.planting.id}>
                          <td><PlantIcon id={r.plant.id} /> {r.plant.name}{n > 1 ? <span className="muted"> ×{n}</span> : null}</td>
                          <td className="muted">{bedName}</td>
                          <td className="tabular">{fmtDate(r.planting.plantedOn!)}</td>
                          <td style={{ minWidth: 150 }}>
                            {(() => {
                              const g = growthStatus(r, weather?.today ?? todayIso);
                              return (
                                <>
                                  <Meter value={Math.min(1, r.progress)} tone={g.tone} label={`${r.plant.name} progress`} />
                                  <span className={`small ${g.tone === 'warning' ? 'warn-ink' : 'muted'}`}>{g.label}</span>
                                </>
                              );
                            })()}
                          </td>
                          <td className="tabular">{r.maturityDate ? fmtDate(r.maturityDate) : '—'}{r.harvestEndDate ? ` – ${fmtDate(r.harvestEndDate)}` : ''}</td>
                          <td>{r.warnings.slice(0, 2).map((w, i) => <div key={i}><Status tone={w.level === 'bad' ? 'critical' : 'warning'}>{fmtDate(w.date)}: {w.kind}</Status></div>)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </PlanSection>
          )}

          {planned && <SeedStartCard year={year} />}
          {planned && <SeedsPanel year={year} />}

          {planned && (
            <PlanSection id="tasks" title="Tasks" summary={tasksSummary} defaultOpen>
              <div className="row between wrap gap no-print">
                <label className="row gap small"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show completed</label>
                {!isMobile && (
                  <button className="link small" disabled={!calendarEvents.length} onClick={downloadCalendar}
                    title={`Download the ${calendarEvents.length} job${calendarEvents.length === 1 ? '' : 's'} still to do in ${year} as an .ics file`}>
                    Add to calendar (.ics)
                  </button>
                )}
              </div>
              {visible.length === 0 && <p className="muted small">Nothing left to do this season{showDone ? '' : ' — tick “Show completed” to see what’s done'}.</p>}
              {monthEntries.map(([month, list], idx) => {
                const defaultMonthOpen = firstOpenIdx >= 0 && (idx === firstOpenIdx || (!isMobile && idx === firstOpenIdx + 1));
                const monthTitle = parseIso(month + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
                return (
                  <details key={`${year}-${month}-${defaultMonthOpen ? 'o' : 'c'}`} className="task-month" open={defaultMonthOpen}>
                    <summary className="task-month-head">
                      <span>{monthTitle}</span>
                      <span className="muted small tabular">· {list.length}</span>
                    </summary>
                    <ul className="tasks">
                      {list.map((r) => {
                        const done = rowDone(r);
                        const overdue = !done && r.date < todayIso && r.kind !== 'harvest';
                        const active = r.date <= todayIso && (r.endDate ?? r.date) >= todayIso;
                        const actionable = !done && r.date <= isoDate(addDays(today, 7)) && ['transplant', 'direct-sow', 'side-dress', 'prep'].includes(r.kind);
                        const bed = garden.beds.find((b) => b.id === r.bedId);
                        return (
                          <li key={r.key} className={`${active ? 'active' : ''} ${done ? 'done' : ''}`}>
                            <span className={`task-verb k-${r.kind}`}>{TASK_LABEL[r.kind]}</span>
                            <span className="grow task-crops">
                              {r.tasks.map((t) => (
                                <span key={t.plantId + t.title} className="task-crop" title={t.title}>
                                  <PlantIcon id={t.plantId} /> {PLANT_BY_ID[t.plantId]?.name}{t.plantingIds.length > 1 ? <span className="muted"> ×{t.plantingIds.length}</span> : null}
                                </span>
                              ))}
                              {bed && <span className="muted small">· {bed.name}</span>}
                            </span>
                            <span className="tabular muted small">{fmtDate(r.date)}{r.endDate ? ` – ${fmtDate(r.endDate)}` : ''}</span>
                            {overdue && <Status tone="warning">due</Status>}
                            {done && <Status tone="good">done</Status>}
                            {actionable && <button className="small" onClick={() => r.tasks.forEach((t) => !(t.done || journalDone(t)) && complete(t))}>Done</button>}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                );
              })}
              {(kinds.has('side-dress') || kinds.has('prep')) && (
                <p className="muted small task-howto">
                  {kinds.has('side-dress') && <><b>Feed:</b> scratch ½" of compost or a balanced organic fertilizer in around the plants, then water. </>}
                  {kinds.has('prep') && <><b>Prep squares:</b> pull the spent crop (compost healthy plants), add a trowel of compost per square, water in.</>}
                </p>
              )}
            </PlanSection>
          )}
          {planned && <SimulatePanel planYear={year} />}
        </div>

        <aside className="side-col">
          {now.length > 0 && (
            <PlanSection id="plantNow" title="Plant now" summary={`${now.length} in window`} defaultOpen>
              <p className="muted small">In their window today for your frost dates — pick one to place in a bed.</p>
              {(['start-indoors', 'direct-sow', 'transplant', 'fall-sow'] as const).map((a) => {
                const list = now.filter((x) => x.action === a);
                if (!list.length) return null;
                return (
                  <div key={a} className="now-group">
                    <div className="now-label small">{NOW_LABEL[a]}</div>
                    <div className="chips">
                      {list.map((x) => (
                        <button
                          key={x.plant.id}
                          type="button"
                          className="chip"
                          title={`Until ${fmtDate(x.until)} — click to plan ${x.plant.name} in a bed`}
                          onClick={() => openBedsWithPlant(x.plant.id, year)}
                        >
                          <PlantIcon id={x.plant.id} /> {x.plant.name}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </PlanSection>
          )}
          {yields.length > 0 && (
            <PlanSection id="harvest" title={`Harvest ${year}`} summary={harvestSummary}>
              <div className="row between wrap gap">
                <p className="muted small grow" style={{ margin: 0 }}>Expected from the plan (typical home-garden yields) vs. logged harvests.</p>
                {year <= journalMaxYear && (
                  <button className="link small no-print" onClick={() => { setUrlSeason(year); setTab('journal'); }}>View in Journal →</button>
                )}
              </div>
              <table className="table">
                <thead><tr><th>Crop</th><th>Sq ft</th><th>Expected</th><th>Logged</th></tr></thead>
                <tbody>
                  {yields.map((y) => (
                    <tr key={y.plantId}>
                      <td><PlantIcon id={y.plantId} /> {PLANT_BY_ID[y.plantId]?.name}</td>
                      <td className="tabular">{y.squares || '—'}</td>
                      <td className="tabular">{y.expectedLb ? `${y.expectedLb.toFixed(1)} lb` : '—'}</td>
                      <td className="tabular">{y.harvestedLb ? `${y.harvestedLb.toFixed(1)} lb` : ''}{y.harvestedCount ? ` ${y.harvestedCount} ct` : ''}{!y.harvestedLb && !y.harvestedCount ? '—' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </PlanSection>
          )}
        </aside>
      </div>
    </div>
  );
}

const addIso = (d: string, n: number) => isoDate(addDays(parseIso(d), n));

type TaskRow = { key: string; date: string; endDate?: string; kind: TaskKind; bedId?: string; tasks: Task[] };

const NOW_LABEL = { 'start-indoors': 'Start seeds indoors', 'direct-sow': 'Sow in the bed', transplant: 'Plant out', 'fall-sow': 'Sow for fall' } as const;

const BUY_DAYS = 14;

function Gantt({ year }: { year: number }) {
  const { garden, todayDate: today, openBedsAtPlanting } = useGarden();
  const site = garden.site;
  const season = seasonFor(site, year);
  const [boxRef, boxW] = useElementWidth<HTMLDivElement>();
  // One row per crop × start date × how it starts (successions show as separate rows).
  // `bedId` / `plantingId`: the first planting of the row, which a click on the row opens in Beds.
  const rows = new Map<string, { plantId: string; start: Date; end: Date; method: string; n: number; planted: boolean; indoors: boolean; bought: string | null; sown?: string; bedId: string; plantingId: string; beds: Set<string> }>();
  for (const bed of garden.beds)
    for (const pl of bed.plantings) {
      if (pl.season !== year || !PLANT_BY_ID[pl.plantId]) continue;
      const iv = plantingInterval(pl, site);
      const bought = boughtAs(pl, PLANT_BY_ID[pl.plantId]);
      const k = `${pl.plantId}|${isoDate(iv.start)}|${pl.method}|${bought ? 'buy' : 'seed'}`;
      const r = rows.get(k);
      if (r) {
        r.n++;
        r.beds.add(bed.name);
        if (pl.sownIndoorsOn && (!r.sown || pl.sownIndoorsOn < r.sown)) r.sown = pl.sownIndoorsOn;
      } else rows.set(k, { plantId: pl.plantId, start: iv.start, end: iv.end, method: pl.method, n: 1, planted: !!pl.plantedOn, indoors: startsIndoors(pl), bought, sown: pl.sownIndoorsOn, bedId: bed.id, plantingId: pl.id, beds: new Set([bed.name]) });
    }
  const list = [...rows.values()].sort((a, b) => a.start.getTime() - b.start.getTime());
  // The chart covers the usual season and stretches, by whole months, to whatever the plan has outside it:
  // seeds started in midwinter, fall crops still being picked after frost, garlic through to next summer.
  const { start, end } = ganttRange(season, list.map((r) => {
    const plant = PLANT_BY_ID[r.plantId];
    const first = r.indoors ? (r.sown ? parseIso(r.sown) : sowIndoorsDate(plant, r.start)) : r.bought ? addDays(r.start, -BUY_DAYS) : r.start;
    return { start: first < r.start ? first : r.start, end: plant.perennial ? null : r.end };
  }));
  const span = end.getTime() - start.getTime();
  const W = Math.max(360, boxW || 640);
  const L = W < 480 ? 116 : 140;
  const rowH = 24;
  const H = 28 + list.length * rowH + 8;
  const x = (d: Date) => L + Math.max(0, Math.min(1, (d.getTime() - start.getTime()) / span)) * (W - L - 8);
  const months: Date[] = [];
  for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d);
  const monthFmt = (W - L) / Math.max(1, months.length) < 28 ? 'narrow' : 'short';
  return (
    <figure className="chart">
      <div className="legend" aria-hidden="true">
        <span className="legend-item"><span className="legend-swatch" style={{ background: 'var(--series-4)' }} />Seedlings indoors</span>
        {list.some((r) => r.bought) && <span className="legend-item"><span className="legend-swatch" style={{ background: 'var(--series-1)' }} />Buy plants</span>}
        <span className="legend-item"><span className="legend-swatch" style={{ background: 'var(--series-3)' }} />In the bed</span>
        <span className="legend-item"><span className="legend-swatch" style={{ background: 'var(--series-2)' }} />Harvest</span>
      </div>
      <div className="chart-box" ref={boxRef}>
        {!list.length && <p className="muted">Plan crops in your beds to see the season timeline.</p>}
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Planting timeline">
          {months.map((m) => (
            <g key={m.toISOString()}>
              <line x1={x(m)} x2={x(m)} y1={18} y2={H - 4} className="grid" />
              <text x={x(m) + 3} y={12} className="axis-label">{m.toLocaleDateString(undefined, { month: monthFmt })}</text>
            </g>
          ))}
          {[season.lastFrost, season.firstFrost].map((d) => <line key={d.toISOString()} x1={x(d)} x2={x(d)} y1={18} y2={H - 4} className="ref-line" />)}
          {today > start && today < end && <line x1={x(today)} x2={x(today)} y1={18} y2={H - 4} className="today-line" />}
          {list.map((r, i) => {
            const plant = PLANT_BY_ID[r.plantId];
            const y = 24 + i * rowH;
            const toHarvest = Math.round(plant.daysToMaturity * (r.method === 'transplant' ? 0.88 : 1));
            const h0 = addDays(r.start, toHarvest);
            // The square stays taken a week past the last picking (clearing it); the harvest bar
            // stops where the Tasks list and the Ready column do.
            const picked = addDays(h0, plant.harvestDays);
            const h1 = plant.perennial || picked > r.end ? r.end : picked;
            const indoor = r.indoors ? (r.sown ? parseIso(r.sown) : sowIndoorsDate(plant, r.start)) : null;
            // Bought plants, crowns or sets: a two-week shopping window ending on plant-out day.
            const buy = r.bought ? addDays(r.start, -BUY_DAYS) : null;
            const bar = (a: Date, b: Date, color: string, label: string, dashed = false) => (
              <rect x={x(a)} y={y + 4} width={Math.max(4, x(b) - x(a))} height={rowH - 10} rx={4} fill={color} opacity={dashed ? 0.55 : 1}>
                <title>{`${plant.name} — ${label}: ${fmtDate(a)} – ${fmtDate(b)}`}</title>
              </rect>
            );
            // Only the window this planting belongs to (the one around its start date): a fall row with
            // the crop's spring window under it, months away from its bar, reads as a mistake.
            const gap = ([a, b]: [Date, Date, Date]) => (r.start < a ? a.getTime() - r.start.getTime() : r.start > b ? r.start.getTime() - b.getTime() : 0);
            const windows = plantingWindows(plant, r.method as 'direct' | 'transplant', season).sort((p, q) => gap(p) - gap(q)).slice(0, 1);
            const where = [...r.beds].join(', ');
            const open = () => openBedsAtPlanting(r.bedId, r.plantingId, year);
            return (
              <g key={i} className="gantt-row" role="button" tabIndex={0} aria-label={`${plant.name}${r.n > 1 ? ` ×${r.n}` : ''}, ${fmtDate(r.start)} in ${where}: open in Beds`}
                onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}>
                <rect className="gantt-hit" x={0} y={y} width={W} height={rowH}><title>{`${plant.name}${r.n > 1 ? ` ×${r.n}` : ''} in ${where} — click to open in Beds`}</title></rect>
                <PlantSvgIcon id={plant.id} x={4} cy={y + rowH / 2} />
                <text x={21} y={y + rowH / 2 + 3} className="axis-label strong">{plant.name}{r.n > 1 ? ` ×${r.n}` : ''}</text>
                {indoor && bar(indoor, r.start, 'var(--series-4)', 'seedlings indoors')}
                {buy && bar(buy, r.start, 'var(--series-1)', `buy ${r.bought}`)}
                {bar(r.start, h0 < r.end ? h0 : r.end, 'var(--series-3)', r.planted ? 'growing' : 'planned', !r.planted)}
                {h0 < r.end && bar(h0, h1, 'var(--series-2)', 'harvest', !r.planted)}
                {windows.map(([a, b], wi) => <line key={wi} x1={x(a)} x2={x(b)} y1={y + rowH - 3} y2={y + rowH - 3} className="window-line"><title>Planting window {fmtDate(a)} – {fmtDate(b)}</title></line>)}
              </g>
            );
          })}
        </svg>
      </div>
      <figcaption className="muted small">Dashed: frost · Solid: today · Underline: planting window · Tap a row to open in Beds.</figcaption>
    </figure>
  );
}
