// Starting seeds indoors for one planting.
import { DAY } from './beds.ts';
import type { BedPlanting } from '../../../core/model/types.ts';
import { useGarden } from '../../state/garden.tsx';
import { type PlantType } from '../../../core/crops/plants.ts';
import { germText, seedlingWeeks, sowIndoorsDate, weeksOld } from '../../../core/planning/seedstart.ts';
import { seasonFor } from '../../../core/planning/schedule.ts';
import { addDays, isoDate, fmtDate, parseIso } from '../../../core/shared/util.ts';
import { Status } from '../../components/Field.tsx';

/** Indoor seed starting for one planting: sow, pot up, harden off, plant out — and recording the sowing. */
export function SeedPlan({ pl, plant, plantOut, onSown }: { pl: BedPlanting; plant: PlantType; plantOut: Date; onSown: (date: string | undefined) => void }) {
  const { garden, todayIso, todayDate: today } = useGarden();
  const s = seasonFor(garden.site, pl.season);
  const weeks = seedlingWeeks(plant);
  const sow = sowIndoorsDate(plant, plantOut);
  const sown = pl.sownIndoorsOn ? parseIso(pl.sownIndoorsOn) : undefined;
  const fromLast = Math.round((plantOut.getTime() - s.lastFrost.getTime()) / (7 * DAY));
  const spring = plantOut < addDays(s.lastFrost, 120);
  const when = spring
    ? fromLast === 0 ? `around your average last frost (${fmtDate(s.lastFrost)})` : `${Math.abs(fromLast)} week${Math.abs(fromLast) > 1 ? 's' : ''} ${fromLast > 0 ? 'after' : 'before'} your average last frost (${fmtDate(s.lastFrost)})`
    : `${Math.round((s.firstFrost.getTime() - plantOut.getTime()) / (7 * DAY))} weeks before your first fall frost (${fmtDate(s.firstFrost)})`;
  const age = sown ? Math.round((plantOut.getTime() - sown.getTime()) / (7 * DAY)) : weeks;
  return (
    <div className="seed-plan">
      <h4>Seed starting</h4>
      <ol className="seed-steps">
        <li className={sown ? 'done' : todayIso >= isoDate(sow) ? 'now' : ''}>
          <span className="ss-when tabular">{fmtDate(sown ?? sow)}</span>
          <span><b>{sown ? 'Sown indoors' : 'Sow indoors'}</b><span className="muted small block">{germText(plant)}</span></span>
        </li>
        {weeks >= 7 && (
          <li><span className="ss-when tabular">{fmtDate(addDays(sown ?? sow, 21))}</span><span><b>Pot up</b><span className="muted small block">Into 3–4" pots once they have true leaves.</span></span></li>
        )}
        <li><span className="ss-when tabular">{fmtDate(addDays(plantOut, -7))}</span><span><b>Harden off</b><span className="muted small block">A week of gradually longer days outside.</span></span></li>
        <li><span className="ss-when tabular">{fmtDate(plantOut)}</span><span><b>Plant out</b><span className="muted small block">{when}{plant.frost === 'tender' ? '; Today warns you if frost is forecast.' : '.'}</span></span></li>
      </ol>
      {sown && Math.abs(age - weeks) >= 2 && <Status tone="info">They’ll be {age} weeks old on plant-out day (usually {weeks}).</Status>}
      <div className="row gap wrap">
        {sown
          ? <span className="small">Sown {fmtDate(sown)} · {weeksOld(pl.sownIndoorsOn!, today)} weeks old</span>
          : <button className="primary small" onClick={() => onSown(todayIso)}>Sown today</button>}
        <label className="row gap small">Sown on <input type="date" value={pl.sownIndoorsOn ?? ''} onChange={(e) => onSown(e.target.value || undefined)} /></label>
      </div>
    </div>
  );
}
