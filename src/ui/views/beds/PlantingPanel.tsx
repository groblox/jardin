// One planting’s dates, harvest and details.
import { type HarvestUnit, HARVEST_UNITS, usualUnit } from '../../../core/planning/journal.ts';
import { PlantingNote } from './PlantingNote.tsx';
import { withNote, withBed } from './beds.ts';
import { SeedPlan } from './SeedPlan.tsx';
import { useState, type ReactNode } from 'react';
import type { BedPlanting, JournalEntry } from '../../../core/model/types.ts';
import type { BedEditor } from './useBedEditor.ts';
import { useGarden } from '../../state/garden.tsx';
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { plantCount } from '../../../core/planning/bed.ts';
import { howOf, howOptions, HOW_LABEL, plantingGuide, type How } from '../../../core/planning/seedstart.ts';
import { plantingInterval, sowingOf, cellsOf } from '../../../core/planning/occupancy.ts';
import { stageAt } from '../../../core/crops/stages.ts';
import { addDays, isoDate, uid, fmtDate, parseIso } from '../../../core/shared/util.ts';
import { SoilSensorField } from '../SoilProbe.tsx';
import { Field, NumberInput, Status } from '../../components/Field.tsx';
import { Meter } from '../../components/Chart.tsx';
import { PlantGuideDisclosure } from '../../components/PlantGuide.tsx';

export function PlantingPanel({ ed, pl, onMove, followSection }: { ed: BedEditor; pl: BedPlanting; onMove: () => void; followSection?: ReactNode }) {
  const { bed, updateBed } = ed;
  const moving = ed.moving === pl.id;
  const { garden, update, removeWithUndo, todayIso, todayDate, server } = useGarden();
  const site = garden.site;
  const plant = PLANT_BY_ID[pl.plantId];
  const iv = plantingInterval(pl, site);
  const st = stageAt(plant, pl.plantedOn, pl.method, todayDate);
  const how = howOf(pl, plant);
  const [qty, setQty] = useState(1);
  const [unit, setUnit] = useState<HarvestUnit>(() => usualUnit(garden, pl.plantId));
  const [noteOpen, setNoteOpen] = useState(false);
  const group = sowingOf(bed, site, pl);
  const [all, setAll] = useState(false);
  const scope = all && group.length > 1 ? group : [pl];
  const scopeIds = new Set(scope.map((p) => p.id));
  const sqs = plant.span > 1 ? 'spots' : 'squares';
  const change = (fn: (p: BedPlanting) => BedPlanting) => updateBed((b) => ({ ...b, plantings: b.plantings.map((p) => (scopeIds.has(p.id) ? fn(p) : p)) }));
  const toPlant = scope.filter((p) => !p.plantedOn).length;
  const toPull = scope.filter((p) => p.plantedOn && !p.removedOn).length;
  const clash = bed.plantings.some((o) => o.id !== pl.id && PLANT_BY_ID[o.plantId] && cellsOf(o).some(([c, r]) => cellsOf(pl).some(([c2, r2]) => c === c2 && r === r2)) && (() => { const oi = plantingInterval(o, site); return oi.start < iv.end && iv.start < oi.end; })());
  const harvested = garden.journal.filter((e) => e.kind === 'harvest' && e.plantingId === pl.id);
  const logHarvest = () => {
    const e: JournalEntry = { id: uid('j'), date: todayIso, kind: 'harvest', bedId: bed.id, plantingId: pl.id, plantId: plant.id, qty, unit };
    update((g) => ({ ...g, journal: [...g.journal, e] }));
  };

  return (
    <div className="sq-inspector-body">
      {clash && <Status tone="warning">Overlaps another crop in these squares — adjust the dates.</Status>}

      {group.length > 1 && (
        <div className="sowing-scope">
          <div className="segmented small" role="group" aria-label="Changes apply to">
            <button className={!all ? 'active' : ''} aria-pressed={!all} onClick={() => setAll(false)}>This {plant.span > 1 ? 'one' : 'square'}</button>
            <button className={all ? 'active' : ''} aria-pressed={all} onClick={() => setAll(true)}>All {group.length} {sqs}</button>
          </div>
        </div>
      )}

      {/* Quick Action Strip at the top so common garden actions are visible immediately without scrolling. */}
      <div className="row gap wrap sq-quick-actions">
        {toPlant > 0 && <button className="primary small" onClick={() => change((p) => (p.plantedOn ? p : { ...p, plantedOn: todayIso }))}>Planted today{scope.length > 1 ? ` · ${toPlant}` : ''}</button>}
        {toPull > 0 && <button className="primary small" onClick={() => change((p) => (p.plantedOn && !p.removedOn ? { ...p, removedOn: todayIso } : p))}>Pulled today{scope.length > 1 ? ` · ${toPull}` : ''}</button>}
        <button className={`small ${moving ? 'toggle-on' : ''}`} aria-pressed={moving} title="Move this planting to other squares (same dates)" onClick={onMove}>{moving ? 'Tap square…' : 'Move'}</button>
        {!plant.perennial && (
          <button className="small" title={`Plan another ${plant.name} sowing ${plant.successionDays ?? 14} days later`} onClick={() => ed.addSuccession(pl)}>+ Succession</button>
        )}
        {!noteOpen && !pl.note && (
          <button className="small" onClick={() => setNoteOpen(true)}>+ Note</button>
        )}
      </div>

      <PlantingNote value={pl.note} onSave={(note) => change((p) => (p.note === note ? p : withNote(p, note)))} open={noteOpen} setOpen={setNoteOpen} />

      {!pl.plantedOn && <p className="small muted" style={{ margin: 0 }}>{plantingGuide(pl, plant)}</p>}

      {pl.plantedOn && !pl.removedOn && (
        <div className="col gap" style={{ gap: 4 }}>
          <div className="row between small">
            <span>Stage: <b>{st.stage}</b></span>
            <span className="muted tabular">harvest ~{fmtDate(addDays(parseIso(pl.plantedOn), Math.round(plant.daysToMaturity * (pl.method === 'transplant' ? 0.88 : 1))))}</span>
          </div>
          <Meter value={Math.min(1, st.frac)} label="Progress to maturity" tone={st.frac >= 1 ? 'good' : 'accent'} />
        </div>
      )}

      <Field label="How it starts">
        <select value={how} onChange={(e) => {
          const h = e.target.value as How;
          change((p) => ({ ...p, method: h === 'direct' ? 'direct' : 'transplant', bought: h === 'bought' ? true : undefined, sownIndoorsOn: h === 'indoors' ? p.sownIndoorsOn : undefined }));
        }}>
          {[...new Set([...howOptions(plant), how])].map((h) => <option key={h} value={h}>{HOW_LABEL[h]}</option>)}
        </select>
      </Field>

      <div className="grid2">
        {plant.span === 1 && (
          <Field label={scope.length > 1 ? 'Plants/sq (each)' : 'Plants/sq'}><NumberInput value={plantCount(pl, plant)} min={1} max={32} onChange={(v) => change((p) => ({ ...p, count: Math.round(v) }))} /></Field>
        )}
        <Field label={how === 'direct' ? 'Sow on' : 'Plant out on'}>
          <input type="date" value={pl.plannedOn ?? isoDate(iv.start)} onChange={(e) => e.target.value && change((p) => ({ ...p, plannedOn: e.target.value }))} />
        </Field>
        <Field label="Planted on">
          <input type="date" value={pl.plantedOn ?? ''} onChange={(e) => change((p) => ({ ...p, plantedOn: e.target.value || undefined }))} />
        </Field>
        {(scope.some((p) => p.plantedOn) || pl.removedOn) && (
          <Field label="Pulled on">
            <input type="date" value={pl.removedOn ?? ''} onChange={(e) => change((p) => ({ ...p, removedOn: e.target.value || undefined }))} />
          </Field>
        )}
      </div>

      {how === 'indoors' && !pl.plantedOn && <SeedPlan pl={pl} plant={plant} plantOut={iv.start} onSown={(d) => change((p) => ({ ...p, sownIndoorsOn: d }))} />}

      <div className="sq-disclosures">
        {pl.plantedOn && (
          <details className="hairline-disclosure">
            <summary>
              <span>Harvest</span>
              <span className="muted small tabular">{harvested.length ? `${harvested.length} logged` : 'Log yield'}</span>
            </summary>
            <div className="hd-body">
              <div className="row gap wrap">
                <NumberInput value={qty} min={0} step={0.25} label="Harvest amount" onChange={setQty} />
                <select value={unit} onChange={(e) => setUnit(e.target.value as HarvestUnit)} aria-label="Unit">
                  {HARVEST_UNITS.map((u) => <option key={u}>{u}</option>)}
                </select>
                <button className="primary small" onClick={logHarvest}>Log harvest</button>
              </div>
              {harvested.length > 0 && <p className="small muted" style={{ margin: 0 }}>Logged: {harvested.map((e) => `${e.qty} ${e.unit}`).join(', ')}</p>}
            </div>
          </details>
        )}
        {(server || pl.soilSensorEntity) && (
          <div className="sq-disclosure-row">
            <SoilSensorField bed={bed} pl={pl} probes={ed.probes} onPlanned={(text, tone = 'good') => ed.setToast({ tone, text })} />
          </div>
        )}
        <div className="sq-disclosure-row">
          <PlantGuideDisclosure
            plant={plant}
            summary="Growing guide"
            hideDepth={!pl.plantedOn && how === 'direct'}
            hideGerm={!pl.plantedOn && how === 'indoors'}
          />
        </div>
        {followSection}
      </div>

      <div className="sq-delete-row">
        <button className="link danger small" onClick={() => removeWithUndo(scope.length > 1 ? `Deleted ${plant.name} (${fmtDate(iv.start)}) from ${scope.length} ${sqs} in ${bed.name}` : `Deleted ${plant.name} planting (${fmtDate(iv.start)}) from ${bed.name}`, withBed(bed.id, (b) => ({ ...b, plantings: b.plantings.filter((p) => !scopeIds.has(p.id)) })))}>
          {scope.length > 1 ? `Delete all ${scope.length} ${sqs}` : 'Delete planting'}
        </button>
      </div>
    </div>
  );
}
