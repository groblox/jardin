// The bed itself: one tile per square foot, with what grows there on the day shown.
import type { CSSProperties } from 'react';
import type { BedPlanting } from '../../../core/model/types.ts';
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { stageAt } from '../../../core/crops/stages.ts';
import { plantCount } from '../../../core/planning/bed.ts';
import { squareSequence } from '../../../core/planning/occupancy.ts';
import { cropsInSquare, type Tile } from '../../../core/planning/place.ts';
import { fmtDate } from '../../../core/shared/util.ts';
import { PlantIcon, usePlantCursor } from '../../components/PlantIcon.tsx';
import { useGarden } from '../../state/garden.tsx';
import { Click } from '../../touch.ts';
import { ProbeBadge } from '../SoilProbe.tsx';
import { sqName } from './beds.ts';
import type { BedEditor } from './useBedEditor.ts';
import type { BedShade } from './useBedShade.ts';
import { useGridInput } from './useGridInput.ts';

const shortNote = (note: string) => (note.length > 140 ? `${note.slice(0, 139)}…` : note);

export function BedGrid({ ed, tiles, shade }: { ed: BedEditor; tiles: Tile[]; shade: BedShade }) {
  const { bed, brush, moving } = ed;
  const input = useGridInput(ed);
  // While a crop is picked, the mouse pointer over the grid is that crop's picture.
  const cursor = usePlantCursor(brush?.kind === 'plant' ? brush.plant.id : null);
  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  return (
    <>
      <div
        className={`sfg ${brush ? 'painting' : ''} ${moving ? 'moving' : ''}`}
        style={{ gridTemplateColumns: `16px repeat(${w}, minmax(var(--sq-min, 44px), var(--sq-max, 72px)))`, ...(cursor ? { '--brush-cursor': cursor } : {}) } as CSSProperties}
        role="grid" aria-label={`${bed.name} square-foot grid`} aria-describedby="sfg-hold-help"
        {...input.handlers}
      >
        <span className="sfg-axis corner" aria-hidden="true" style={{ gridColumn: 1, gridRow: 1 }} />
        {Array.from({ length: w }, (_, c) => (
          <span key={`col-${c}`} className="sfg-axis col" aria-hidden="true" style={{ gridColumn: c + 2, gridRow: 1 }}>{String.fromCharCode(65 + c)}</span>
        ))}
        {Array.from({ length: h }, (_, r) => (
          <span key={`row-${r}`} className="sfg-axis row" aria-hidden="true" style={{ gridColumn: 1, gridRow: r + 2 }}>{r + 1}</span>
        ))}
        {tiles.map((tile) => <Square key={`${tile.col}-${tile.row}`} ed={ed} tile={tile} shade={shade} input={input} />)}
      </div>
      <p id="sfg-hold-help" className="visually-hidden">Press the menu key or Shift+F10 on a planted square for its quick actions.</p>
    </>
  );
}

function Square({ ed, tile, shade, input }: { ed: BedEditor; tile: Tile; shade: BedShade; input: ReturnType<typeof useGridInput> }) {
  const { garden } = useGarden();
  const { bed, brush, moving, dates: { season, view } } = ed;
  const { col, row, cols, rows, area, planting: pl, next } = tile;
  const w = Math.round(bed.widthFt);
  const at = (i: number) => ({ col: i % w, row: Math.floor(i / w) });
  const merged = cols * rows > 1;
  const plant = pl && PLANT_BY_ID[pl.plantId];
  const isAnchor = !!pl && pl.col === col && pl.row === row;
  const { hours, deficit } = shade.over(area);

  const counts = area.map((i) => cropsInSquare(bed, at(i), season));
  const most = Math.max(...counts);
  const busiest = at(area[counts.indexOf(most)]);
  const sequence = most > 1
    ? squareSequence(bed, garden.site, busiest.col, busiest.row, season).map((x) => `${x.plant.name} ${fmtDate(x.iv.start)} – ${fmtDate(x.iv.end)}`).join(' → ')
    : '';

  const covers = (s: { col: number; row: number } | null) => !!s && s.col >= col && s.col < col + cols && s.row >= row && s.row < row + rows;
  const menuHere = covers(ed.menu);
  const what = plant ? `${plant.name} ${pl.plantedOn ? `(planted ${fmtDate(pl.plantedOn)})` : '(planned)'}`
    : next ? `Next: ${PLANT_BY_ID[next.p.plantId].name} ${fmtDate(next.iv.start)}` : 'Empty';
  const title = [
    `${sqName(col, row)}: ${what}${hours != null ? ` · ${hours.toFixed(1)} h sun` : ''}`,
    sequence && `This season: ${sequence}`,
    pl?.note && `Note: ${shortNote(pl.note)}`,
  ].filter(Boolean).join('\n');
  const className = ['sq', merged && 'merged', pl && 'filled', covers(ed.sel) && 'selected', pl && !isAnchor && 'cont', pl && !pl.plantedOn && 'is-planned', moving && pl?.id === moving && 'is-moving', menuHere && 'menu-open'].filter(Boolean).join(' ');

  return (
    <button
      role="gridcell"
      aria-colspan={merged ? cols : undefined} aria-rowspan={merged ? rows : undefined}
      aria-haspopup={pl || next ? 'dialog' : undefined} aria-expanded={menuHere || undefined}
      aria-label={`${sqName(col, row)}: ${what}`} className={className} title={title}
      data-c={col} data-r={row} data-cw={cols} data-rh={rows}
      style={{
        gridColumn: `${col + 2} / span ${cols}`,
        gridRow: `${row + 2} / span ${rows}`,
        ...(merged ? { aspectRatio: `${cols} / ${rows}` } : {}),
        ...(shade.shown && deficit >= 0.5 ? { '--shade': Math.min(0.55, 0.12 + deficit * 0.07).toFixed(2) } : {}),
      } as CSSProperties}
      onClick={(e) => {
        const viaKeyboard = e.detail === 0;
        input.press(viaKeyboard ? { col, row } : input.squareIn(e.currentTarget, e.clientX, e.clientY), viaKeyboard);
      }}
    >
      {pl && plant && (isAnchor ? <InGround pl={pl} view={view} /> : <PlantIcon className="sq-icon faint" id={plant.id} />)}
      {isAnchor && pl?.soilSensorEntity && <ProbeBadge garden={garden} entity={pl.soilSensorEntity} probes={ed.probes} />}
      {!plant && next && (
        <span className="sq-next">
          <PlantIcon id={next.p.plantId} />
          <span className="tabular">{fmtDate(next.iv.start, { month: 'numeric', day: 'numeric' })}</span>
        </span>
      )}
      {most > 1 && (
        <span className="sq-multi" title={`${most} crops here this season: ${sequence}${brush || moving ? '' : `\n${Click} to show the next one`}`}
          onClick={(e) => {
            if (brush || moving) return;
            e.stopPropagation();
            ed.showNextIn(busiest);
          }}>{most}</span>
      )}
      {isAnchor && ed.warnings.some((x) => x.plantingId === pl.id && x.level !== 'info') && <span className="sq-warn" aria-label="Has warnings">!</span>}
      {(pl ? isAnchor && pl.note : next?.p.note) && <span className="sq-note" role="img" aria-label="Has a note" />}
      {!plant && !next && shade.shown && deficit >= 1 && <span className="sq-sun tabular">{hours!.toFixed(0)}h</span>}
    </button>
  );
}

function InGround({ pl, view }: { pl: BedPlanting; view: Date }) {
  const plant = PLANT_BY_ID[pl.plantId];
  const count = plantCount(pl, plant);
  const { stage, frac } = stageAt(plant, pl.plantedOn, pl.method, view);
  return (
    <>
      <PlantIcon className="sq-icon" id={plant.id} />
      <span className="sq-count tabular">{count > 1 ? `×${count}` : ''}</span>
      {stage !== 'planned' && <span className="sq-stage" style={{ width: `${Math.min(100, frac * 100)}%` }} />}
    </>
  );
}
