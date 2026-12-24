// Trees & buildings step: fetch a USGS LiDAR scan, choose it as the shade source, compare with traced shapes.
import { useEffect, useState } from 'react';
import { useGarden } from '../state/garden.tsx';
import { api } from '../api.ts';
import { FT_PER_M, mapToLatLon } from '../../core/site/geo.ts';
import { computeSunMap } from '../../core/sun/sunmap.ts';
import { growingSeasonDates } from '../../core/sun/samples.ts';
import { pointInPolygon } from '../../core/shared/polygon.ts';
import { lotPolygon } from '../../core/site/lot.ts';
import type { ShadeSite } from '../../core/sun/transmission.ts';
import { fmtDate } from '../../core/shared/util.ts';
import { Status } from '../components/Field.tsx';

const MONTH_LEAFLESS = new Set([10, 11, 0, 1, 2, 3]); // Nov–Apr (northern hemisphere)

function yardStats(site: ShadeSite) {
  const dates = growingSeasonDates(site, new Date().getFullYear(), 4);
  const m = computeSunMap(site, dates, { cellFt: 3, stepMin: 30 });
  const lot = lotPolygon(site);
  let sum = 0, n = 0, full = 0;
  for (let r = 0; r < m.rows; r++)
    for (let c = 0; c < m.cols; c++) {
      const i = r * m.cols + c;
      if (m.blocked[i] || !pointInPolygon((c + 0.5) * m.cellFt, (r + 0.5) * m.cellFt, lot)) continue;
      sum += m.sunHours[i];
      n++;
      if (m.sunHours[i] >= 6) full++;
    }
  return n ? { avg: sum / n, full: full / n } : null;
}

/** `compact`: when the scan is in use, show a status line and the switch, with the details folded away. */
export function LidarPanel({ overlay, setOverlay, compact }: { overlay: boolean; setOverlay: (v: boolean) => void; compact?: boolean }) {
  const { garden, update, server, lidar, shadeSite } = useGarden();
  const site = garden.site;
  const ref = site.lidar;
  const on = site.shadeSource === 'lidar' && !!ref;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cmp, setCmp] = useState<{ traced: ReturnType<typeof yardStats>; scan: ReturnType<typeof yardStats> } | null>(null);

  // Compare the two shade sources (coarse, a fraction of a second) once the scan is on the map.
  const cmpKey = JSON.stringify([site.obstacles, site.boundary, site.geo, site.northDeg, !!lidar.hf]);
  useEffect(() => {
    if (!lidar.hf || !ref) return setCmp(null);
    const t = setTimeout(() => setCmp({ traced: yardStats({ ...shadeSite, shadeSource: 'traced' }), scan: yardStats({ ...shadeSite, shadeSource: 'lidar' }) }), 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmpKey]);

  if (!server) return <p className="small muted">The laser scan is read by the Jardin server — start it with <code>npm start</code>.</p>;

  const fetchScan = async () => {
    setBusy(true);
    setErr(null);
    try {
      const c = mapToLatLon(site, site.widthFt / 2, site.depthFt / 2);
      // The yard plus ~70 m around it, so neighbours' tall trees are included.
      const radiusM = Math.round(Math.min(200, Math.max(100, Math.hypot(site.widthFt, site.depthFt) / 2 / FT_PER_M + 70)));
      const lat = +c.lat.toFixed(5);
      const lon = +c.lon.toFixed(5);
      const p = await api.lidar(lat, lon, radiusM);
      update((g) => ({
        ...g,
        site: { ...g.site, shadeSource: 'lidar', lidar: { source: p.source, acquired: p.acquired, lat, lon, radiusM, density: p.density, fetchedAt: new Date().toISOString() } },
      }));
      setOverlay(true);
    } catch (e: any) {
      setErr(/404|No USGS/.test(e.message) ? 'No USGS laser scan covers this address yet.' : e.message);
    } finally {
      setBusy(false);
    }
  };
  const setSource = (s: 'traced' | 'lidar') => update((g) => ({ ...g, site: { ...g.site, shadeSource: s } }));
  const remove = () => update((g) => ({ ...g, site: { ...g.site, shadeSource: 'traced', lidar: undefined } }));

  if (!ref) {
    return (
      <div className="callout lidar-callout">
        <p><b>Use a laser scan of your neighbourhood.</b> The US Geological Survey flies airborne LiDAR that measures the real height and shape of every tree and roof. It’s free; Jardin downloads the part around your yard (about 10 seconds).</p>
        <div className="row gap wrap">
          <button className="primary" onClick={fetchScan} disabled={busy}>{busy ? 'Downloading the scan…' : 'Look for a laser scan'}</button>
        </div>
        {err && <Status tone="warning">{err}</Status>}
      </div>
    );
  }

  const month = ref.acquired ? new Date(ref.acquired + 'T12:00:00').getMonth() : null;
  const leafless = month != null && MONTH_LEAFLESS.has(site.lat >= 0 ? month : (month + 6) % 12);
  const toggle = (
    <div className="segmented small" role="radiogroup" aria-label="Shade from">
      <button role="radio" aria-checked={on} className={on ? 'active' : ''} onClick={() => setSource('lidar')}>Use the scan</button>
      <button role="radio" aria-checked={!on} className={!on ? 'active' : ''} onClick={() => setSource('traced')}>Use traced shapes</button>
    </div>
  );
  const overlayBox = <label className="row gap small"><input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} /> Show the scan’s heights on the map</label>;
  const status = <>{lidar.loading && <p className="small muted">Loading the scan…</p>}{lidar.error && <Status tone="warning">{lidar.error}</Status>}</>;
  const about = (
    <>
      <p className="small">
        USGS 3DEP <span className="muted">({ref.source})</span>{ref.acquired ? <>, flown {fmtDate(ref.acquired, { month: 'long', day: 'numeric', year: 'numeric' })}</> : ''} · {ref.density} points/m² · {Math.round(ref.radiusM * 2 * FT_PER_M)} ft square around the yard.
        {leafless && ' Trees were bare or just leafing out then, so Jardin takes only their size and shape from the scan and adds summer leaves itself.'}
      </p>
      {cmp?.traced && cmp.scan && (
        <table className="table compact-cmp">
          <thead><tr><th>Growing season</th><th>Traced shapes</th><th>Laser scan</th></tr></thead>
          <tbody>
            <tr><td>Average sun in the yard</td><td className="tabular">{cmp.traced.avg.toFixed(1)} h</td><td className="tabular"><b>{cmp.scan.avg.toFixed(1)} h</b></td></tr>
            <tr><td>Yard with full sun (6 h+)</td><td className="tabular">{Math.round(cmp.traced.full * 100)}%</td><td className="tabular"><b>{Math.round(cmp.scan.full * 100)}%</b></td></tr>
          </tbody>
        </table>
      )}
    </>
  );
  const note = on
    ? 'Shade now comes from the scan. Traced trees and buildings are kept for reference but don’t cast shade (the scan already has them); fences still do. Anything planted or cut down since the flight isn’t in the scan.'
    : 'Shade comes from the traced trees and buildings.';

  // In use: one status line and the switch; the rest is a click away.
  if (compact && on) {
    return (
      <div className="callout lidar-callout compact">
        <div className="row between wrap gap">
          <span><b>Shade from the laser scan</b>{ref.acquired && <span className="muted small"> · flown {fmtDate(ref.acquired, { month: 'short', year: 'numeric' })}</span>}</span>
          {toggle}
        </div>
        {status}
        {overlayBox}
        <details className="sub-details">
          <summary className="small">About the scan and how it compares</summary>
          {about}
          <p className="small muted">{note}</p>
          <button className="link small" onClick={remove}>Remove the scan</button>
        </details>
      </div>
    );
  }
  return (
    <div className="callout lidar-callout">
      <div className="row between wrap gap">
        <b>Laser scan</b>
        {toggle}
      </div>
      {about}
      {status}
      {overlayBox}
      <p className="small muted">{note}</p>
      <button className="link small" onClick={remove}>Remove the scan</button>
    </div>
  );
}
