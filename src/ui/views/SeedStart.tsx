import { useMemo } from 'react';
import { useGarden } from '../state/garden.tsx';
import { germText, HARDEN_OFF_STEPS, seedStartRows, SOW_INDOORS_HOW, weeksOld, type SeedStartRow } from '../../core/planning/seedstart.ts';
import { addDays, fmtDate, isoDate, parseIso } from '../../core/shared/util.ts';
import { Status } from '../components/Field.tsx';
import { PlanSection } from '../components/Page.tsx';
import { PlantIcon } from '../components/PlantIcon.tsx';

/** Record (or clear) the indoor sowing date on a group of plantings. */
function useMarkSown() {
  const { update } = useGarden();
  return (ids: string[], date: string | undefined) =>
    update((g) => ({ ...g, beds: g.beds.map((b) => ({ ...b, plantings: b.plantings.map((p) => (ids.includes(p.id) ? { ...p, sownIndoorsOn: date } : p)) })) }));
}

function StatusCell({ r, today }: { r: SeedStartRow; today: Date }) {
  const markSown = useMarkSown();
  const todayIso = isoDate(today);
  switch (r.status) {
    case 'planted':
      return <Status tone="good">Planted out</Status>;
    case 'sown':
      return (
        <span className="seed-state">
          <Status tone="good">Growing · {weeksOld(r.sownOn!, today)} wk</Status>
          <button className="link small" onClick={() => markSown(r.plantingIds, undefined)} title="Clear the sowing date">Undo</button>
        </span>
      );
    case 'due':
    case 'late':
      return (
        <span className="seed-state">
          <Status tone="warning">{r.status === 'due' ? (todayIso < isoDate(r.sow) ? `Sow ${fmtDate(r.sow, { weekday: 'short' })}` : 'Sow now') : 'Late — sow now'}</Status>
          <button className="primary small" onClick={() => markSown(r.plantingIds, todayIso)}>Sown today</button>
        </span>
      );
    default: {
      const days = Math.round((r.sow.getTime() - today.getTime()) / 86400000);
      return <span className="muted small">in {days > 13 ? `${Math.round(days / 7)} weeks` : `${days} days`}</span>;
    }
  }
}

/** Plan: everything to raise from seed indoors this season, by sowing date. */
export function SeedStartCard({ year }: { year: number }) {
  const { garden, todayDate: today } = useGarden();
  const rows = useMemo(() => seedStartRows(garden, year, today), [garden, year, today]);
  if (!rows.length) return null;
  const beds = (ids: string[]) => ids.map((id) => garden.beds.find((b) => b.id === id)?.name).filter(Boolean).join(', ');
  const open = rows.filter((r) => r.status !== 'planted').length;
  const firstOpen = rows.find((r) => r.status !== 'planted');
  const summary = open ? `${open} to start${firstOpen ? `, first ${fmtDate(firstOpen.sow)}` : ''}` : 'All planted out';
  return (
    <PlanSection id="seedStart" title="Seed starting" summary={summary} className="seed-card">
      <p className="muted small">Sowing dates count back from each crop’s plant-out date, so seedlings are the right age when it’s safe for them to go out.</p>
      <ul className="seed-rows">
        {rows.map((r) => (
          <li key={r.key} className={`seed-row s-${r.status}`}>
            <PlantIcon className="seed-icon" id={r.plant.id} />
            <div className="grow">
              <div><b>{r.plant.name}</b> <span className="muted small">{r.cells} cells for {r.plants} plant{r.plants > 1 ? 's' : ''} · {beds(r.bedIds)}</span></div>
              <div className="seed-dates small tabular">
                <span><span className="muted">{r.sownOn ? 'Sown' : 'Sow'}</span> {fmtDate(r.sownOn ?? r.sow)}</span>
                {r.potUp && <span><span className="muted">Pot up</span> {fmtDate(r.sownOn ? addDays(parseIso(r.sownOn), 21) : r.potUp)}</span>}
                <span><span className="muted">Harden off</span> {fmtDate(r.hardenOff)}</span>
                <span><span className="muted">Plant out</span> <b>{fmtDate(r.plantOut)}</b></span>
              </div>
              {r.status !== 'planted' && <div className="muted small">{germText(r.plant)}{r.ageAtPlantOut != null ? ` They’ll be ${r.ageAtPlantOut} weeks old at plant-out (usually ${r.weeks}).` : ''}</div>}
            </div>
            <div className="seed-status"><StatusCell r={r} today={today} /></div>
          </li>
        ))}
      </ul>
      <details className="sub-details small">
        <summary>How to start seeds</summary>
        <p>{SOW_INDOORS_HOW}</p>
        <p>Pot long-grown seedlings (tomatoes, peppers, herbs) up into 3–4" pots once they have true leaves.</p>
        <p>Harden off in the last week before planting out: {HARDEN_OFF_STEPS} Bring them in on cold nights (below 50°F for warm-season crops, 40°F for cool-season ones).</p>
      </details>
    </PlanSection>
  );
}

/** Today: seedlings growing indoors right now. */
export function SeedlingsCard() {
  const { garden, setTab, todayDate: today } = useGarden();
  const rows = useMemo(() => {
    const y = today.getFullYear();
    return [y - 1, y, y + 1].flatMap((yr) => seedStartRows(garden, yr, today)).filter((r) => r.status === 'sown');
  }, [garden, today]);
  if (!rows.length) return null;
  return (
    <section className="section">
      <div className="section-head">
        <h3>Seedlings indoors</h3>
        <button className="link small" onClick={() => setTab('plan')}>Seed plan</button>
      </div>
      <ul className="seedlings hairline-list">
        {rows.map((r) => {
          const days = Math.round((r.plantOut.getTime() - today.getTime()) / 86400000);
          return (
            <li key={r.key}>
              <PlantIcon id={r.plant.id} />
              <span className="grow"><b>{r.plant.name}</b> <span className="muted small">×{r.plants} · {weeksOld(r.sownOn!, today)} wk old</span></span>
              <span className="small tabular muted">{days > 0 ? `out in ${days > 13 ? `${Math.round(days / 7)} wk` : `${days} d`}` : 'ready to go out'}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
