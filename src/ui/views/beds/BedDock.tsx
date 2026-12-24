// The phone's bar along the bottom of the Beds page.
import { fmtDate } from '../../../core/shared/util.ts';
import { Icon } from '../../components/Icon.tsx';
import { PlantIcon } from '../../components/PlantIcon.tsx';
import { BrushHelp, movingPlant } from './GridHint.tsx';
import type { BedEditor } from './useBedEditor.ts';

export function BedDock({ ed }: { ed: BedEditor }) {
  const { brush, brushWindows, moving } = ed;
  return (
    <div className={`beds-dock ${brush || moving ? 'active' : ''}`} role="region" aria-label="Bed actions">
      {moving ? (
        <>
          <span className="dock-label small"><b>Move {movingPlant(ed)?.name ?? 'planting'}</b> · tap a square</span>
          <button className="small" onClick={() => ed.pickMoving(null)}>Cancel</button>
        </>
      ) : brush?.kind === 'plant' ? (
        <>
          <button type="button" className="dock-brush-info" onClick={() => ed.setPickerOpen(true)} title="Pick another crop">
            <PlantIcon id={brush.plant.id} />
            <span className="dock-label small">
              <b>{brush.plant.name}</b>
              {brushWindows.length > 0 && <span className="muted"> · {fmtDate(brushWindows[0][0])}–{fmtDate(brushWindows[0][1])}</span>}
            </span>
          </button>
          <BrushHelp ed={ed} />
          <button className="primary small" onClick={() => ed.pickBrush(null)}>Done</button>
        </>
      ) : brush?.kind === 'erase' ? (
        <>
          <span className="dock-label small"><b>⌫ Erasing squares</b> · tap to remove</span>
          <button className="primary small" onClick={() => ed.pickBrush(null)}>Done</button>
        </>
      ) : (
        <>
          <button className="primary dock-primary with-icon" onClick={() => ed.setPickerOpen(true)}><Icon name="plus" size={16} /> Plant crop</button>
          <button className="dock-btn" onClick={() => ed.pickBrush({ kind: 'erase' })}>⌫ Erase</button>
          <button className="dock-btn with-icon" onClick={() => ed.setAutoFill(true)}><Icon name="sparkle" size={15} /> Auto-fill</button>
        </>
      )}
    </div>
  );
}
