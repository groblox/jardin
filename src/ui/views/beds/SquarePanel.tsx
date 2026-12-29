// Everything about one square: what grew, grows and could grow there.
import { type Sel, sqName } from './beds.ts';
import { PlantingPanel } from './PlantingPanel.tsx';
import { useMemo } from 'react';
import type { BedEditor } from './useBedEditor.ts';
import { useGarden } from '../../state/garden.tsx';
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { followOns } from '../../../core/planning/succession.ts';
import { plantingInterval, squareHistory } from '../../../core/planning/occupancy.ts';
import { isoDate, uid, fmtDate } from '../../../core/shared/util.ts';
import { Icon } from '../../components/Icon.tsx';
import { PlantIcon } from '../../components/PlantIcon.tsx';

export function SquarePanel({ ed, sel, inSheet = false }: { ed: BedEditor; sel: NonNullable<Sel>; inSheet?: boolean }) {
  const { garden } = useGarden();
  const { bed, dates: { season } } = ed;
  const { col, row, plantingId: selectedId } = sel;
  const onSelect = (plantingId: string) => ed.setSel({ ...sel, plantingId });
  const site = garden.site;
  const hist = squareHistory(bed, site, col, row).reverse();
  const pl = selectedId ? bed.plantings.find((p) => p.id === selectedId) : undefined;
  const last = hist.filter((x) => x.pl.season === season && !x.plant.perennial).sort((a, b) => b.iv.end.getTime() - a.iv.end.getTime())[0]?.pl;
  const suggestions = useMemo(() => (last ? followOns(bed, site, last, 6) : []), [bed, site, last]);
  const selPlant = pl ? PLANT_BY_ID[pl.plantId] : undefined;

  return (
    <div className="sq-inspector">
      {!inSheet && (
        <div className="row between sq-inspector-head">
          <h3>Square {sqName(col, row)}{selPlant ? <span className="muted"> · {selPlant.name}</span> : ''}</h3>
          <button className="icon-btn" onClick={ed.closeSquare} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
      )}

      {hist.length === 0 ? (
        <div className="col gap">
          <p className="muted small">Nothing planned in square {sqName(col, row)}.</p>
          {inSheet && (
            <button className="primary small with-icon" onClick={() => { ed.setSel(null); ed.setPickerOpen(true); }} style={{ alignSelf: 'flex-start' }}>
              <Icon name="plus" size={15} /> Plant a crop here
            </button>
          )}
        </div>
      ) : (
        <div className="sq-seq-pills" role="tablist" aria-label={`Crops in square ${sqName(col, row)}`}>
          {hist.map(({ pl: p, plant, iv }) => {
            const state = !p.plantedOn ? 'planned' : p.removedOn ? 'done' : 'growing';
            return (
              <button
                key={p.id}
                role="tab"
                aria-selected={p.id === selectedId}
                className={`chip sq-seq-pill ${p.id === selectedId ? 'active' : ''}`}
                onClick={() => onSelect(p.id)}
                title={`${plant.name} ${p.season}: ${fmtDate(iv.start)} – ${plant.perennial && !p.removedOn ? 'perennial' : fmtDate(iv.end)} (${state})`}
              >
                <PlantIcon id={plant.id} />
                <span>{plant.name}</span>
                <span className="muted small tabular">{p.season} · {state}</span>
              </button>
            );
          })}
        </div>
      )}

      {pl && (
        <PlantingPanel
          key={pl.id}
          ed={ed}
          pl={pl}
          onMove={() => {
            ed.pickMoving(ed.moving === pl.id ? null : pl.id);
            if (inSheet) ed.setSel(null);
          }}
          followSection={last && suggestions.length > 0 ? (
            <details className="hairline-disclosure">
              <summary>
                <span>Plant after {PLANT_BY_ID[last.plantId].name}</span>
                <span className="muted small tabular">after {fmtDate(plantingInterval(last, site).end)}</span>
              </summary>
              <div className="hd-body">
                <p className="muted small" style={{ margin: 0 }}>Fits the gap before frost, ranked for rotation and feeding.</p>
                <ul className="follow hairline-list">
                  {suggestions.map((f) => (
                    <li key={f.plant.id}>
                      <PlantIcon id={f.plant.id} />
                      <span className="grow">
                        <b>{f.plant.name}</b> <span className="muted small">{f.method === 'transplant' ? 'transplant' : 'sow'} {fmtDate(f.start)}</span>
                        <span className="muted small block">{f.why}</span>
                      </span>
                      <button className="small" onClick={() => ed.addPlanting(
                        { id: uid('pl'), plantId: f.plant.id, col: last.col, row: last.row, method: f.method, season: last.season, plannedOn: isoDate(f.start) },
                        `${f.plant.name} planned for ${fmtDate(f.start)} after ${PLANT_BY_ID[last.plantId].name}`,
                      )}>Plan</button>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ) : null}
        />
      )}
    </div>
  );
}
