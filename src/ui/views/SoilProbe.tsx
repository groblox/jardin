// A soil probe (#1, #2, …) on a planting: the badge on a bed square and the picker in the planting's panel.
import type { Bed, BedPlanting, Garden } from '../../core/model/types.ts';
import { PLANT_BY_ID } from '../../core/crops/plants.ts';
import { assignPlantingSoilSensor, probeHolders, probeLabel, type SoilProbe } from '../../core/water/soilprobes.ts';
import { useGarden } from '../state/garden.tsx';
import { probeState, type ProbeState } from '../sensors.tsx';
import { Field, Status } from '../components/Field.tsx';

/** No probe list yet (Home Assistant hasn't answered): show the number alone rather than calling it missing. */
const stateOf = (garden: Garden, entity: string, probes: SoilProbe[]): ProbeState | null =>
  probes.length ? probeState(garden, entity, probes.find((p) => p.id === entity)) : null;

const GLYPH: Record<ProbeState['kind'], string> = { ok: '', dry: '↓', stale: '…', offline: '×', missing: '?' };

/** The small "#2 42%" pill on a square. Narrow squares show "#2" and a symbol for dry / quiet / offline. */
export function ProbeBadge({ garden, entity, probes }: { garden: Garden; entity: string; probes: SoilProbe[] }) {
  const label = probeLabel(entity, probes);
  const st = stateOf(garden, entity, probes);
  const kind = st?.kind ?? 'unknown';
  const words = st ? [`soil sensor ${label}`, st.pct ?? st.short, st.note].filter(Boolean).join(', ') : `soil sensor ${label}`;
  return (
    <span className={`sq-probe ${kind}`} title={words} aria-label={words}>
      {label}
      <span className="sq-probe-g" aria-hidden="true">{GLYPH[st?.kind ?? 'ok']}</span>
      {st && <span className="sq-probe-v tabular" aria-hidden="true">{st.short}</span>}
    </span>
  );
}

/** The probe choice for one planting. Choosing one that sits in another planting moves it here. */
export function SoilSensorField({ bed, pl, probes, onPlanned }: { bed: Bed; pl: BedPlanting; probes: SoilProbe[]; onPlanned: (t: string, tone?: 'good' | 'warning') => void }) {
  const { garden, update, setTab } = useGarden();
  const holders = probeHolders(garden);
  const cur = pl.soilSensorEntity;
  const plantName = PLANT_BY_ID[pl.plantId]?.name ?? pl.plantId;
  const st = cur ? stateOf(garden, cur, probes) : null;
  const curLabel = cur ? probeLabel(cur, probes) : '';
  const known = !cur || probes.some((p) => p.id === cur);
  const choose = (id: string) => {
    const prior = id ? holders.get(id) : undefined;
    update((g) => assignPlantingSoilSensor(g, bed.id, pl.id, id || null));
    if (id && prior && prior.plantingId !== pl.id) onPlanned(`${probeLabel(id, probes)} moved from ${prior.text} to ${prior.bedId === bed.id ? '' : bed.name + ' · '}${plantName}`);
    else if (id) onPlanned(`${probeLabel(id, probes)} is now in ${plantName}`);
  };
  const option = (p: SoilProbe) => {
    const s = probeState(garden, p.id, p);
    const h = holders.get(p.id);
    const where = h && h.plantingId !== pl.id ? ` (on ${h.text})` : '';
    return `${p.label} · ${s.kind === 'ok' || s.kind === 'dry' ? s.pct : s.kind === 'stale' ? 'no recent reading' : 'offline'} · ${p.name}${where}`;
  };
  return (
    <details className="sub-details soil-sensor">
      <summary className="small">
        Soil sensor: {cur ? <b>{curLabel}{st ? ` · ${st.pct ?? (st.kind === 'stale' ? 'no recent reading' : st.kind === 'missing' ? 'not found' : st.short)}` : ''}</b> : 'none'}
        {st?.kind === 'dry' && <span className="probe-flag dry"> dry</span>}
      </summary>
      <Field label="Soil sensor in this planting">
        <select value={cur ?? ''} onChange={(e) => choose(e.target.value)}>
          <option value="">None</option>
          {!known && cur && <option value={cur}>{cur} (not found in Home Assistant)</option>}
          {probes.map((p) => <option key={p.id} value={p.id}>{option(p)}</option>)}
        </select>
      </Field>
      {st && st.note && <Status tone={st.kind === 'dry' ? 'warning' : 'info'}>{curLabel}: {st.note}{st.kind === 'stale' || st.kind === 'offline' ? '. Not used for watering alerts until it reports again.' : ''}</Status>}
      <p className="small muted">A sensor sits in one planting at a time; choosing one that’s in another planting moves it here. It stays with this planting, and isn’t copied to a later sowing.{' '}
        <button className="link small" onClick={() => setTab('settings')}>All soil sensors</button></p>
    </details>
  );
}
