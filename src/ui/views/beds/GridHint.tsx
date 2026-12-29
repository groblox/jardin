// One line above the grid saying what a click does now.
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { fmtDate } from '../../../core/shared/util.ts';
import { HelpTip } from '../../components/Page.tsx';
import { PlantGuideDisclosure } from '../../components/PlantGuide.tsx';
import { PlantIcon } from '../../components/PlantIcon.tsx';
import { useGarden } from '../../state/garden.tsx';
import { Click, click, isTouch } from '../../touch.ts';
import type { BedEditor } from './useBedEditor.ts';

/** The crop on the move, if any. */
export function movingPlant({ bed, moving }: BedEditor) {
  const pl = moving ? bed.plantings.find((p) => p.id === moving) : undefined;
  return pl && PLANT_BY_ID[pl.plantId];
}

/** The picked crop: spacing, sun, when it goes in here, and its growing guide. */
export function BrushHelp({ ed }: { ed: BedEditor }) {
  const { todayDate } = useGarden();
  const { brush, brushHow, brushWindows, dates } = ed;
  if (brush?.kind !== 'plant') return null;
  const { plant } = brush;
  return (
    <HelpTip label={`Planting ${plant.name}`}>
      <p style={{ margin: '0 0 6px' }}>
        <b>{plant.name}</b> ({plant.span > 1 ? `${plant.span}×${plant.span} squares` : `${plant.perSquare} per square`} · {plant.minSunHours}h+ sun · {plant.daysToMaturity} days)
      </p>
      <p style={{ margin: 0 }}>
        {brushWindows.length
          ? <>It goes in on the first free day of its {brushHow?.method === 'direct' ? 'sowing' : 'planting'} window — {brushWindows.map(([a, b]) => `${fmtDate(a)} – ${fmtDate(b)}`).join(' or ')} — from the date shown{dates.view < todayDate ? ' (or today)' : ''}. </>
          : <>No planting window for it with your frost dates. </>}
        {isTouch ? 'A busy square you tap is queued after its crop.' : 'Drag to fill several; a busy square you click is queued after its crop.'}
      </p>
      <PlantGuideDisclosure plant={plant} hideSun />
    </HelpTip>
  );
}

export function GridHint({ ed }: { ed: BedEditor }) {
  const { brush, brushWindows, moving } = ed;
  const moved = movingPlant(ed);
  return (
    <div className={`grid-hint small ${brush || moving ? 'active' : ''}`} role="status">
      {moving ? (
        <>
          <span className="grow grid-hint-text"><b>Move {moved?.name ?? 'planting'}</b> — {click} its new square{moved && moved.span > 1 ? ' (top-left)' : ''}; dates stay the same.</span>
          <button className="small" onClick={() => ed.pickMoving(null)}>Cancel</button>
        </>
      ) : brush?.kind === 'plant' ? (
        <>
          <PlantIcon id={brush.plant.id} />
          <span className="grow grid-hint-text">
            <b>{Click} squares for {brush.plant.name}</b>{' '}
            <span className="muted">· {brushWindows.length ? brushWindows.map(([a, b]) => `${fmtDate(a)}–${fmtDate(b)}`).join(' or ') : 'no window for your frost dates'}</span>
          </span>
          <BrushHelp ed={ed} />
          <button className="small" onClick={() => ed.pickBrush(null)}>Done</button>
        </>
      ) : brush?.kind === 'erase' ? (
        <>
          <span className="grow grid-hint-text"><b>Eraser</b> — click or drag across squares to remove what’s there on or after this date.</span>
          <button className="small" onClick={() => ed.pickBrush(null)}>Done</button>
        </>
      ) : (
        <>
          <span className="grow muted grid-hint-text">Pick a plant to place it · click a square for details · right-click for quick actions</span>
          <HelpTip label="How the bed grid works">
            <p style={{ margin: 0 }}>
              Pick a plant, then click squares to plan it (or drag across several). Click a planted square to see its dates and change them — or <b>right-click</b> it for quick actions.
            </p>
          </HelpTip>
        </>
      )}
    </div>
  );
}
