import { useState, type FormEvent } from 'react';
import { clearSample, hasSampleData } from '../../../../core/gardenfile/setup.ts';
import { fmtDate } from '../../../../core/shared/util.ts';
import { mapToLatLon } from '../../../../core/site/geo.ts';
import { clearBoundary, polygonArea } from '../../../../core/site/lot.ts';
import { distanceKm } from '../../../../core/weather/weather.ts';
import { api } from '../../../api.ts';
import { Field, NumberInput, Status } from '../../../components/Field.tsx';
import { HelpTip } from '../../../components/Page.tsx';
import { useFrostEstimate } from '../../../frost.ts';
import { useGarden } from '../../../state/garden.tsx';
import { Click, click, isTouch } from '../../../touch.ts';
import { UnderlayPanel } from '../UnderlayPanel.tsx';
import type { SiteEditor } from '../useSiteEditor.ts';
import { StepIntro } from './StepIntro.tsx';

export function YardStep({ editor }: { editor: SiteEditor }) {
  const tracing = editor.tool === 'lot';
  const startTrace = () => {
    editor.select(null);
    editor.setFlat(true);
    editor.setTool('lot');
  };
  const { garden, update, server } = useGarden();
  const site = garden.site;
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<{ label: string; lat: number; lon: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sample = hasSampleData(garden);
  const frost = useFrostEstimate();

  const goTo = (lat: number, lon: number) => {
    // Frost dates belong to a place: re-estimate them when the garden moves somewhere new.
    if (!site.frostAt || distanceKm(site.frostAt, { lat, lon }) > 40) void frost.run(+lat.toFixed(6), +lon.toFixed(6));
    update((g) => ({
      ...g,
      // A new place: centre the photo on the lot and drop any outline traced somewhere else.
      site: { ...g.site, lat: +lat.toFixed(6), lon: +lon.toFixed(6), boundary: undefined, geo: { lat, lon, x: g.site.widthFt / 2, y: g.site.depthFt / 2 } },
    }));
    setHits(null);
  };
  const search = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const m = q.trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      goTo(Number(m[1]), Number(m[2]));
      return;
    }
    if (!server) {
      setErr('Address search needs the Jardin server — paste coordinates (e.g. 40.0559, -75.1915) instead.');
      return;
    }
    setBusy(true);
    try {
      const r = await api.geocode(q);
      if (r.length === 1) goTo(r[0].lat, r[0].lon);
      else setHits(r);
      if (!r.length) setErr('No match — try adding the town, or paste coordinates.');
    } catch (ex) {
      setErr(String((ex as Error).message ?? ex));
    } finally {
      setBusy(false);
    }
  };
  const gps = () => {
    setErr(null);
    navigator.geolocation?.getCurrentPosition((p) => goTo(p.coords.latitude, p.coords.longitude), (e) => setErr(e.message), { enableHighAccuracy: true, timeout: 10000 });
  };
  // Rotate about the lot centre so the yard stays in place.
  const rotate = (deg: number) =>
    update((g) => {
      const c = mapToLatLon(g.site, g.site.widthFt / 2, g.site.depthFt / 2);
      return { ...g, site: { ...g.site, northDeg: ((Math.round(deg) % 360) + 360) % 360, geo: { ...c, x: g.site.widthFt / 2, y: g.site.depthFt / 2 } } };
    });
  const rot = site.northDeg > 180 ? site.northDeg - 360 : site.northDeg;

  return (
    <>
      <StepIntro
        title="Your yard"
        sub="Place your lot on the map to model sun & shade."
        help={
          <HelpTip label="About tracing your yard">
            <p>Find your address or coordinates, then trace your lot corners on the aerial photo (or use a rectangle). Shade, sun hours, and bed placement all calculate from here.</p>
          </HelpTip>
        }
      />
      {sample && (
        <div className="callout">
          <p>You're looking at a <b>made-up sample yard</b>.</p>
          <button className="primary" onClick={() => update(clearSample)}>Clear it and start mine</button>
        </div>
      )}
      <ol className="howto">
        <li>
          <b>Find your address.</b>
          <form className="row gap" onSubmit={search}>
            <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="123 Main St, Town — or 40.05, -75.19" aria-label="Address or coordinates" />
            <button type="submit" disabled={busy || !q.trim()}>{busy ? '…' : 'Find'}</button>
          </form>
          {hits && hits.length > 1 && (
            <ul className="hits">
              {hits.map((h, i) => <li key={i}><button className="link" onClick={() => goTo(h.lat, h.lon)} title={h.label}>{h.label.split(', ').slice(0, 4).join(', ')}</button></li>)}
            </ul>
          )}
          <button className="link small" onClick={gps}>or use this device's location</button>
          {err && <Status tone="warning">{err}</Status>}
          {frost.busy && <p className="small muted">Working out frost dates for this location…</p>}
          {frost.msg && <p className="small"><Status tone={frost.msg.tone}>{frost.msg.tone === 'good' ? `Frost dates set for here: last spring frost ${fmtDate('2000-' + site.lastFrost)}, first fall frost ${fmtDate('2000-' + site.firstFrost)}.` : frost.msg.text}</Status></p>}
        </li>
        <li>
          <b>Outline your lot.</b>
          {site.boundary ? (
            <>
              <p className="small">
                Traced: <b>{site.boundary.length} corners</b>, about <b>{Math.round(polygonArea(site.boundary)).toLocaleString()} sq ft</b>.
                Drag a corner on the map to adjust it, drag a <b>+</b> to add one, double-{click} a corner to remove it.
              </p>
              <div className="row gap wrap">
                <button onClick={startTrace} disabled={tracing}>⬠ Trace again</button>
                <button className="link small" onClick={() => update(clearBoundary)}>use a plain rectangle instead</button>
              </div>
            </>
          ) : (
            <>
              <p className="small">{Click} each corner of your property on the photo — fence corners, where the lot meets the sidewalk — then {click} the first corner again to finish.{isTouch ? ' Drag with one finger to move around, pinch to zoom.' : ''}</p>
              <button className="primary" onClick={startTrace} disabled={tracing}>{tracing ? `Tracing — ${click} the corners on the map…` : '⬠ Trace your lot'}</button>
              <details className="small">
                <summary>Or use a plain rectangle</summary>
                <div className="grid2">
                  <Field label="Width (left to right)"><NumberInput value={site.widthFt} min={10} max={1000} suffix="ft" onChange={(v) => update((g) => ({ ...g, site: { ...g.site, widthFt: Math.round(v) } }))} /></Field>
                  <Field label="Depth (top to bottom)"><NumberInput value={site.depthFt} min={10} max={1000} suffix="ft" onChange={(v) => update((g) => ({ ...g, site: { ...g.site, depthFt: Math.round(v) } }))} /></Field>
                </div>
                <p>Then drag the photo so your yard fills the outline. If the lot lines aren't straight up-and-across, turn the photo:</p>
                <div className="row gap">
                  <input className="grow" type="range" min={-180} max={180} step={1} value={rot} onChange={(e) => rotate(+e.target.value)} aria-label="Turn the photo" />
                  <NumberInput value={rot} min={-180} max={180} suffix="°" label="Photo rotation in degrees" onChange={rotate} />
                </div>
              </details>
            </>
          )}
        </li>
      </ol>
      <details className="small">
        <summary>No usable photo of your yard? Use your own plan or picture instead</summary>
        <UnderlayPanel />
      </details>
    </>
  );
}
