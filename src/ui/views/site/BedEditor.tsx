import type { Bed } from '../../../core/model/types.ts';
import { plantingsOutside } from '../../../core/planning/bed.ts';
import { bedSunHours } from '../../../core/sun/bedsun.ts';
import { sunCategory } from '../../../core/sun/sunmap.ts';
import { Field, NumberInput, Status } from '../../components/Field.tsx';
import { useGarden } from '../../state/garden.tsx';
import { BedTurn } from './BedTurn.tsx';
import type { SiteEditor } from './useSiteEditor.ts';

export function BedEditor({ bed, editor }: { bed: Bed; editor: SiteEditor }) {
  const { sun } = useGarden();
  const set = (patch: Partial<Bed>) => editor.updateBed(bed.id, (b) => ({ ...b, ...patch }));
  const outside = plantingsOutside(bed).length;
  const hours = sun.season && bedSunHours(sun.season, bed);
  return (
    <div className="col gap">
      <div className="grid2">
        <Field label="Name"><input value={bed.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Raised height"><NumberInput value={bed.heightFt} step={0.5} min={0} suffix="ft" onChange={(v) => set({ heightFt: v })} /></Field>
        <Field label="Width"><NumberInput value={bed.widthFt} min={1} max={20} suffix="ft" onChange={(v) => set({ widthFt: Math.round(v) })} /></Field>
        <Field label="Length"><NumberInput value={bed.lengthFt} min={1} max={40} suffix="ft" onChange={(v) => set({ lengthFt: Math.round(v) })} /></Field>
        <Field label="From the left"><NumberInput value={bed.x} suffix="ft" onChange={(v) => set({ x: v })} /></Field>
        <Field label="From the top"><NumberInput value={bed.y} suffix="ft" onChange={(v) => set({ y: v })} /></Field>
      </div>
      {outside > 0 && <Status tone="warning">{outside} planting{outside > 1 ? 's' : ''} no longer fit{outside > 1 ? '' : 's'} this bed. Make it bigger again, or remove {outside > 1 ? 'them' : 'it'} on the Beds page.</Status>}
      <BedTurn bed={bed} onTurn={(deg) => editor.turn(bed.id, deg)} canDrag={editor.flat && editor.step === 'beds'} />
      {hours != null && <p className="small flush">Growing-season sun: <b>{hours.toFixed(1)} h/day</b> — {sunCategory(hours).label}</p>}
      <div className="row gap wrap">
        <button className="primary small" onClick={() => editor.openBed(bed.id)}>Plan plantings →</button>
        <button className="danger small" onClick={editor.removeSelected}>Delete</button>
      </div>
    </div>
  );
}
