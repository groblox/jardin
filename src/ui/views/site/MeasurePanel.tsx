import { useState } from 'react';
import { NumberInput } from '../../components/Field.tsx';
import { useGarden } from '../../state/garden.tsx';
import type { SiteEditor, Span } from './useSiteEditor.ts';

/** The length just measured; with the gardener's own plan on the map, its real length sets the plan's scale. */
export function MeasurePanel({ span, setMeasure }: { span: Span; setMeasure: SiteEditor['setMeasure'] }) {
  const { garden, update } = useGarden();
  const { underlay } = garden.site;
  const { x0, y0, x1, y1 } = span;
  const measured = Math.hypot(x1 - x0, y1 - y0);
  const [real, setReal] = useState(Math.round(measured));
  const scalePlan = () => {
    if (!underlay) return;
    const k = real / measured;
    update((g) => ({ ...g, site: { ...g.site, underlay: { ...underlay, widthFt: underlay.widthFt * k, x: x0 - (x0 - underlay.x) * k, y: y0 - (y0 - underlay.y) * k } } }));
    setMeasure({ x0, y0, x1: x0 + (x1 - x0) * k, y1: y0 + (y1 - y0) * k });
  };
  return (
    <section className="section">
      <div className="row between"><h3>Measured {measured.toFixed(1)} ft</h3><button className="link" onClick={() => setMeasure(null)} aria-label="Close">✕</button></div>
      {underlay && (
        <>
          <p className="small">Enter the real length of this line to scale your photo:</p>
          <div className="row gap">
            <NumberInput value={real} min={0.5} step={0.5} suffix="ft" onChange={setReal} />
            <button className="primary small" onClick={scalePlan}>Scale photo</button>
          </div>
        </>
      )}
    </section>
  );
}
