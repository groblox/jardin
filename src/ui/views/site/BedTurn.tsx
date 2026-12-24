import type { Bed } from '../../../core/model/types.ts';
import { normAngle } from '../../../core/site/bedgeo.ts';
import { NumberInput } from '../../components/Field.tsx';
import { useGarden } from '../../state/garden.tsx';
import { isTouch } from '../../touch.ts';

/** The selected bed's turn on the map: 90° steps, a slider, an exact angle, and squaring up to the lot. */
export function BedTurn({ bed, onTurn, canDrag }: { bed: Bed; onTurn: (deg: number) => void; canDrag: boolean }) {
  const { garden } = useGarden();
  const rot = bed.rotDeg ?? 0;
  // The lot's main direction: its longest side, folded to the nearest quarter turn of the map.
  const lot = garden.site.boundary;
  let lotDeg: number | null = null;
  if (lot && lot.length >= 3) {
    let best = 0;
    for (let i = 0; i < lot.length; i++) {
      const [x0, y0] = lot[i];
      const [x1, y1] = lot[(i + 1) % lot.length];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len > best) {
        best = len;
        lotDeg = Math.round(((((Math.atan2(x1 - x0, -(y1 - y0)) * 180) / Math.PI) % 90) + 135) % 90 - 45);
      }
    }
  }
  const showLot = lotDeg != null && lotDeg !== 0 && Math.abs((((rot - lotDeg) % 90) + 135) % 90 - 45) > 0.5;
  // Of the lot's four directions, the one closest to the bed's turn now (so its grid doesn't flip around).
  const lotTarget = lotDeg == null ? 0 : normAngle(lotDeg + Math.round((rot - lotDeg) / 90) * 90);
  return (
    <>
      {/* Not a <label>: a click on its text would press the first button inside. */}
      <div className="field" role="group" aria-label="Turn the bed">
        <span className="field-label">Turn on the map</span>
        <div className="underlay-turn">
          <button className="small" title="Turn 90° counter-clockwise" aria-label="Turn 90° counter-clockwise" onClick={() => onTurn(rot - 90)}>⟲ 90°</button>
          <input className="grow" type="range" min={-180} max={180} step={1} value={rot} onChange={(e) => onTurn(+e.target.value)} aria-label="Turn angle" />
          <button className="small" title="Turn 90° clockwise" aria-label="Turn 90° clockwise" onClick={() => onTurn(rot + 90)}>90° ⟳</button>
          <NumberInput value={rot} min={-180} max={180} step={0.5} suffix="°" onChange={onTurn} />
        </div>
      </div>
      {(rot !== 0 || showLot) && (
        <div className="row gap wrap">
          {rot !== 0 && <button className="small" onClick={() => onTurn(0)}>Square to the map (0°)</button>}
          {showLot && <button className="small" onClick={() => onTurn(lotTarget)}>Line up with the lot ({lotTarget}°)</button>}
        </div>
      )}
      <p className="muted small">
        {canDrag ? <>Or drag the round handle on the map — it snaps square to the map, the lot lines and nearby walls and fences{isTouch ? '' : ' (hold Shift to turn freely)'}. </> : null}
        The handle sits on the side that’s the top of this bed’s grid on the Beds page. Turning a bed keeps its plantings; their sun is re-checked.
      </p>
    </>
  );
}
