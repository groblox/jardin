import { useState } from 'react';
import { Field, NumberInput } from '../../components/Field.tsx';
import { fileToDataUrl } from '../../image.ts';
import { useGarden } from '../../state/garden.tsx';

export function UnderlayPanel() {
  const { garden, update } = useGarden();
  const u = garden.site.underlay;
  const [busy, setBusy] = useState(false);
  const setU = (patch: Partial<NonNullable<typeof u>>) => u && update((g) => ({ ...g, site: { ...g.site, underlay: g.site.underlay && { ...g.site.underlay, ...patch } } }));
  const rot = u?.rotDeg ?? 0;
  /** Any angle → (-180, 180], rounded to half a degree. */
  const turn = (deg: number) => {
    const a = ((((Math.round(deg * 2) / 2 + 180) % 360) + 360) % 360) - 180;
    return a === -180 ? 180 : a;
  };
  return (
    <section className="section">
      <h4>Your own plan or photo</h4>
      {!u ? (
        <>
          <p className="muted small">Screenshot your yard from a satellite or plat map, add it here, then use <b>Measure</b> along a known length to set its scale. Draw buildings, trees and beds on top.</p>
          <label className="file-btn">
            <input type="file" accept="image/*" disabled={busy} onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setBusy(true);
              try {
                const dataUrl = await fileToDataUrl(f);
                update((g) => ({ ...g, site: { ...g.site, underlay: { dataUrl, x: 0, y: 0, widthFt: g.site.widthFt, opacity: 0.6 } } }));
              } finally {
                setBusy(false);
              }
            }} />
            <span>{busy ? 'Loading…' : 'Choose image…'}</span>
          </label>
        </>
      ) : (
        <>
          <div className="grid2">
            <Field label="Photo width"><NumberInput value={u.widthFt} min={5} step={1} suffix="ft" onChange={(v) => setU({ widthFt: v })} /></Field>
            <Field label="Opacity"><input type="range" min={0.1} max={1} step={0.05} value={u.opacity} onChange={(e) => setU({ opacity: +e.target.value })} /></Field>
            <Field label="Offset left"><NumberInput value={u.x} step={1} suffix="ft" onChange={(v) => setU({ x: v })} /></Field>
            <Field label="Offset top"><NumberInput value={u.y} step={1} suffix="ft" onChange={(v) => setU({ y: v })} /></Field>
          </div>
          {/* Not a <label>: a click on its text would press the first button inside. */}
          <div className="field" role="group" aria-label="Turn the photo">
            <span className="field-label">Turn the photo</span>
            <div className="underlay-turn">
              <button className="small" title="Turn 90° counter-clockwise" aria-label="Turn 90° counter-clockwise" onClick={() => setU({ rotDeg: turn(rot - 90) })}>⟲ 90°</button>
              <input className="grow" type="range" min={-180} max={180} step={0.5} value={rot} onChange={(e) => setU({ rotDeg: turn(+e.target.value) })} aria-label="Turn angle" />
              <button className="small" title="Turn 90° clockwise" aria-label="Turn 90° clockwise" onClick={() => setU({ rotDeg: turn(rot + 90) })}>90° ⟳</button>
              <NumberInput value={rot} min={-180} max={180} step={0.5} suffix="°" onChange={(v) => setU({ rotDeg: turn(v) })} />
            </div>
          </div>
          <p className="muted small">Turn it until walls and lot lines run straight up-and-across (or match the aerial photo), then Measure along a known length to scale it. It turns about its centre.</p>
          <div className="row gap wrap">
            {rot !== 0 && <button className="small" onClick={() => setU({ rotDeg: 0 })}>Straighten (0°)</button>}
            <button className="danger" onClick={() => update((g) => ({ ...g, site: { ...g.site, underlay: undefined } }))}>Remove photo</button>
          </div>
        </>
      )}
    </section>
  );
}
