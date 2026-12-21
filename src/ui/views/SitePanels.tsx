// Side-panel pieces for the Site & sun page: obstacle editor, sun inspector, measure, own-image underlay.
import { useMemo, useState } from 'react';
import type { Bed, Obstacle, Pt } from '../../core/types.ts';
import { useGarden } from '../store.tsx';
import { daySamples, horizonProfile, pointDay, pointYear, sunCategory } from '../../core/shade.ts';
import { sampleMap } from '../../core/placement.ts';
import { fmtTime } from '../format.ts';
import { rampCss } from '../sunColors.ts';
import { Field, NumberInput, Status } from '../components/Field.tsx';
import { Chart } from '../components/Chart.tsx';
import { SunPath } from '../components/SunPath.tsx';
import { fileToDataUrl } from '../image.ts';
import { polygonArea } from '../../core/lot.ts';
import { isoDate } from '../../core/util.ts';
import { bedSquareCentres, normAngle } from '../../core/bedgeo.ts';
import { isTouch } from '../touch.ts';

export function bbox(pts: Pt[]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

export function sampleBedSun(m: NonNullable<ReturnType<typeof useGarden>['sun']['season']>, b: Bed) {
  const pts = bedSquareCentres(b);
  return pts.reduce((s, [x, y]) => s + sampleMap(m, 'sunHours', x, y), 0) / Math.max(1, pts.length);
}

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

export function ObstacleEditor({ o, onChange }: { o: Obstacle; onChange: (fn: (o: Obstacle) => Obstacle) => void }) {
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

export function PointInspector({ x, y, onClose, inSheet = false }: { x: number; y: number; onClose: () => void; inSheet?: boolean }) {
  const { garden, sun, weather } = useGarden();
  const site = garden.site;
  const [date, setDate] = useState(isoDate(new Date()));
  const z0 = 1;
  const year = new Date().getFullYear();
  const d = useMemo(() => new Date(date + 'T12:00:00'), [date]);
  const south = site.lat < 0;

  const data = useMemo(() => {
    const day = pointDay(site, x, y, z0, d, 5);
    const months = pointYear(site, x, y, z0, year);
    const horizon = horizonProfile(site, x, y, z0, d);
    const path = (dt: Date) => daySamples(site, dt, 10).map((s) => ({ az: s.az, el: s.el, t: s.t }));
    const paths = [
      { id: 'date', label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), color: 'var(--series-1)', points: path(d) },
      { id: 'summer', label: 'Summer solstice', color: 'var(--series-2)', points: path(new Date(year, south ? 11 : 5, 21, 12)) },
      { id: 'equinox', label: 'Equinox', color: 'var(--series-3)', points: path(new Date(year, 2, 20, 12)) },
      { id: 'winter', label: 'Winter solstice', color: 'var(--series-4)', points: path(new Date(year, south ? 5 : 11, 21, 12)) },
    ];
    return { day, months, horizon, paths };
  }, [site, x, y, d, year, south]);

  const seasonSun = sun.season ? sampleMap(sun.season, 'sunHours', x, y) : null;
  const cat = sunCategory(seasonSun ?? data.day.sunHours);
  const first = data.day.samples[0];
  const last = data.day.samples[data.day.samples.length - 1];
  const fmt = (t: number) => fmtTime(t, weather?.timezone);
  const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

  return (
    <section className={inSheet ? 'inspector col gap' : 'section inspector'}>
      {!inSheet && (
        <div className="row between">
          <h3>Sun at ({x.toFixed(0)}, {y.toFixed(0)}) ft</h3>
          <button className="link" onClick={onClose} aria-label="Close inspector">✕</button>
        </div>
      )}
      <div className="row gap wrap">
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Inspect date" />
      </div>
      <dl className="metric-row metric-row-3">
        <div className="metric-item">
          <dt>Direct sun</dt>
          <dd className="tabular">{data.day.sunHours.toFixed(1)} h</dd>
          <span className="metric-sub muted">of {data.day.daylightH.toFixed(1)} h</span>
        </div>
        <div className="metric-item">
          <dt>Season avg</dt>
          <dd className="tabular">{seasonSun != null ? `${seasonSun.toFixed(1)} h` : '…'}</dd>
          <span className="metric-sub muted">{cat.label}</span>
        </div>
        <div className="metric-item">
          <dt>Clear DLI</dt>
          <dd className="tabular">{data.day.dli.toFixed(0)}</dd>
          <span className="metric-sub muted">mol/m²/d</span>
        </div>
      </dl>
      {first && (
        <div className="daystrip" aria-label="Sun and shade through the day">
          <div className="daystrip-bar">
            {data.day.samples.map((s, i) => (
              <span key={i} style={{ background: rampCss(s.trans * 0.85) }} title={`${fmt(s.t)} — ${s.trans > 0.95 ? 'sun' : s.trans < 0.05 ? 'shade' : `${Math.round(s.trans * 100)}% sun`}`} />
            ))}
          </div>
          <div className="row between small muted tabular"><span>{fmt(first.t)}</span><span>Sun ▮ / shade ▯</span><span>{fmt(last.t)}</span></div>
        </div>
      )}
      <SunPath horizon={data.horizon} paths={data.paths} now={null} size={inSheet ? 270 : 300} timeZone={weather?.timezone} />
      <Chart
        ariaLabel="Direct sun versus daylight by month"
        title="Direct sun vs. daylight, 21st of each month"
        labels={MONTHS}
        formatLabel={(_, i) => new Date(year, i, 1).toLocaleDateString(undefined, { month: 'long' })}
        series={[
          { id: 'day', label: 'Daylight', color: 'var(--series-neutral)', kind: 'bar', values: data.months.map((m) => m.daylightH) },
          { id: 'sun', label: 'Direct sun here', color: 'var(--series-2)', kind: 'bar', values: data.months.map((m) => m.sunHours) },
        ]}
        format={(v) => `${v.toFixed(1)}h`}
        refLines={[{ y: 6, label: 'Full sun 6h' }]}
        height={175}
      />
    </section>
  );
}

export function MeasurePanel({ m, onClose, onCalibrate, hasUnderlay }: { m: { x0: number; y0: number; x1: number; y1: number }; onClose: () => void; onCalibrate: (realFt: number) => void; hasUnderlay: boolean }) {
  const d = Math.hypot(m.x1 - m.x0, m.y1 - m.y0);
  const [real, setReal] = useState(Math.round(d));
  return (
    <section className="section">
      <div className="row between"><h3>Measured {d.toFixed(1)} ft</h3><button className="link" onClick={onClose} aria-label="Close">✕</button></div>
      {hasUnderlay ? (
        <>
          <p className="small">Enter the real length of this line to scale your photo:</p>
          <div className="row gap">
            <NumberInput value={real} min={0.5} step={0.5} suffix="ft" onChange={setReal} />
            <button className="primary small" onClick={() => onCalibrate(real)}>Scale photo</button>
          </div>
        </>
      ) : <p className="muted small">Add a photo underlay below to trace your property at true scale.</p>}
    </section>
  );
}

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
