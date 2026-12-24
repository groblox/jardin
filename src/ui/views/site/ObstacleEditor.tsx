import type { Obstacle } from '../../../core/model/types.ts';
import { polygonArea } from '../../../core/site/lot.ts';
import { obstacleCentre } from '../../../core/site/survey.ts';
import { Field, NumberInput, Status } from '../../components/Field.tsx';

export function ObstacleEditor({ o, onChange, onMove }: { o: Obstacle; onChange: (fn: (o: Obstacle) => Obstacle) => void; onMove: (dx: number, dy: number) => void }) {
  const [x, y] = obstacleCentre(o);
  // Editing anything but the name counts as having reviewed an imported value.
  const set = <K extends string>(k: K, v: unknown) => onChange((x) => ({ ...x, [k]: v, review: k === 'name' ? x.review : undefined }) as Obstacle);
  return (
    <>
    {o.review && (
      <div className="review-note small">
        <Status tone="warning">Check this</Status> {o.review}{' '}
        <button className="link" onClick={() => onChange((x) => ({ ...x, review: undefined }))}>Looks right</button>
      </div>
    )}
    <div className="grid2">
      <Field label="Name"><input value={o.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label="Height"><NumberInput value={o.heightFt} min={0.5} step={0.5} suffix="ft" onChange={(v) => set('heightFt', v)} /></Field>
      <Field label="Middle, from left"><NumberInput value={+x.toFixed(1)} suffix="ft" onChange={(v) => onMove(v - x, 0)} /></Field>
      <Field label="Middle, from top"><NumberInput value={+y.toFixed(1)} suffix="ft" onChange={(v) => onMove(0, v - y)} /></Field>
      {o.kind === 'building' && (
        <Field label="Footprint"><span className="small tabular">{Math.round(polygonArea(o.points))} sq ft · {o.points.length} corners</span></Field>
      )}
      {o.kind === 'tree' && (
        <>
          <Field label="Canopy radius"><NumberInput value={o.canopyRadiusFt} min={1} suffix="ft" onChange={(v) => set('canopyRadiusFt', v)} /></Field>
          <Field label="Lowest branches"><NumberInput value={o.trunkHeightFt} min={0} suffix="ft" onChange={(v) => set('trunkHeightFt', Math.min(v, o.heightFt - 1))} /></Field>
          <Field label="Type">
            <select value={o.deciduous ? 'd' : 'e'} onChange={(e) => set('deciduous', e.target.value === 'd')}>
              <option value="d">Deciduous (leafless in winter)</option>
              <option value="e">Evergreen</option>
            </select>
          </Field>
        </>
      )}
      {o.kind === 'fence' && (
        <Field label="Density">
          <select value={o.transmittance} onChange={(e) => set('transmittance', +e.target.value)}>
            <option value={0}>Solid (privacy fence, wall)</option>
            <option value={0.25}>Dense hedge / slatted</option>
            <option value={0.5}>Lattice / loose hedge</option>
            <option value={0.85}>Chain-link / wire</option>
          </select>
        </Field>
      )}
    </div>
    </>
  );
}
