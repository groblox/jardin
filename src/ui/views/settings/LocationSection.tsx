// Where the garden is, and its frost dates.
import { useState } from 'react';
import type { Site } from '../../../core/model/types.ts';
import { useGarden } from '../../state/garden.tsx';
import { frostDatesStale } from '../../../core/weather/weather.ts';
import { useFrostEstimate } from '../../frost.ts';
import { fmtDate } from '../../../core/shared/util.ts';
import { StatusCard } from '../../components/StatusCard.tsx';
import { withFrostDates } from '../../../core/gardenfile/location.ts';
import { sunTimes } from '../../../core/sun/solar.ts';
import { Field, NumberInput, Status } from '../../components/Field.tsx';
import { fmtTime } from '../../format.ts';

/** Garden name, where it is, the lot and north (mostly set on Site & sun), and the frost dates. */
export function LocationSection() {
  const { garden, update, weather, openSiteStep } = useGarden();
  const site = garden.site;
  const setSite = (patch: Partial<Site>) =>
    update((g) => {
      const site = { ...g.site, ...patch };
      // Moving the location more than ~500 m means the photo placement no longer applies.
      const geo = g.site.geo;
      if (geo && (patch.lat != null || patch.lon != null) && Math.hypot(site.lat - geo.lat, (site.lon - geo.lon) * Math.cos((site.lat * Math.PI) / 180)) > 0.0045) site.geo = undefined;
      return { ...g, site };
    });
  /** Hand-entered frost dates: planned crops move with them. */
  const setFrost = (patch: Partial<Pick<Site, 'lastFrost' | 'firstFrost'>>) =>
    update((g) => withFrostDates(g, { ...patch, frostAt: { lat: g.site.lat, lon: g.site.lon } }).garden);
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const frost = useFrostEstimate();

  const locate = () => {
    setGeoErr(null);
    navigator.geolocation?.getCurrentPosition(
      (p) => setSite({ lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4) }),
      (e) => setGeoErr(e.message),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const now = new Date();
  const st = sunTimes(now.getFullYear(), now.getMonth(), now.getDate(), site.lat, site.lon);
  const toMD = (v: string) => v.slice(5);
  const fromMD = (md: string) => `${now.getFullYear()}-${md}`;
  const stale = frostDatesStale(site);
  const frostRange = `${fmtDate(fromMD(site.lastFrost))} – ${fmtDate(fromMD(site.firstFrost))}`;
  const status = stale
    ? { text: `${site.name} · frost dates need review`, attention: true, tone: 'warning' as const }
    : { text: `${site.name} · ${frostRange}`, attention: false, tone: 'good' as const };

  return (
    <StatusCard id="set-location" title="Location & frost" status={status}>
      <Field label="Garden name"><input value={site.name} onChange={(e) => setSite({ name: e.target.value })} /></Field>
      <div className="setting-row">
        <div>
          <div className="field-label">Where it is</div>
          <div className="tabular">{Math.abs(site.lat).toFixed(4)}° {site.lat >= 0 ? 'N' : 'S'}, {Math.abs(site.lon).toFixed(4)}° {site.lon >= 0 ? 'E' : 'W'}{site.geo ? <span className="muted small"> · from your lot on the aerial photo</span> : null}</div>
          <div className="muted small">
            {site.boundary ? `Lot traced on the map (${site.boundary.length} corners, ${site.widthFt}×${site.depthFt} ft overall)` : `Lot ${site.widthFt}×${site.depthFt} ft`} · north {site.northDeg}° from top
          </div>
        </div>
        <button className="small" onClick={() => openSiteStep('yard')}>Open on Site &amp; sun</button>
      </div>

      <h4>Frost dates</h4>
      <p className="muted small">Sowing, seed-starting, planting-out and harvest dates count from these; planned crops move when they change.</p>
      {stale && !frost.msg && <Status tone="warning">These weren’t worked out for your location yet.</Status>}
      <div className="grid2">
        <Field label="Average last spring frost"><input type="date" value={fromMD(site.lastFrost)} onChange={(e) => e.target.value && setFrost({ lastFrost: toMD(e.target.value) })} /></Field>
        <Field label="Average first fall frost"><input type="date" value={fromMD(site.firstFrost)} onChange={(e) => e.target.value && setFrost({ firstFrost: toMD(e.target.value) })} /></Field>
      </div>
      <div className="row gap wrap">
        <button className="small" onClick={() => frost.run(site.lat, site.lon)} disabled={frost.busy}>{frost.busy ? 'Reading 10 years of local weather…' : 'Estimate from local weather history'}</button>
        {frost.msg && <Status tone={frost.msg.tone}>{frost.msg.text}</Status>}
      </div>

      <details className="sub-details">
        <summary className="small">Enter coordinates, lot size and north by hand</summary>
        <div className="grid2">
          <Field label="Latitude"><NumberInput value={site.lat} step={0.0001} min={-89} max={89} onChange={(v) => setSite({ lat: v })} /></Field>
          <Field label="Longitude"><NumberInput value={site.lon} step={0.0001} min={-180} max={180} onChange={(v) => setSite({ lon: v })} /></Field>
        </div>
        <button className="small" onClick={locate}>Use this device’s location</button>
        {geoErr && <Status tone="critical">{geoErr}</Status>}
        <p className="muted small">Moving the garden more than about 500 m un-pins the aerial photo, so you’d trace the lot again.</p>
        {!site.boundary && (
          <div className="grid2">
            <Field label="Lot width (left–right)"><NumberInput value={site.widthFt} min={10} max={1000} suffix="ft" onChange={(v) => setSite({ widthFt: v })} /></Field>
            <Field label="Lot depth (top–bottom)"><NumberInput value={site.depthFt} min={10} max={1000} suffix="ft" onChange={(v) => setSite({ depthFt: v })} /></Field>
          </div>
        )}
        <Field label="North on the map" hint="Bearing clockwise from the top of the map where true north points. Use a phone compass standing at the property facing the map's 'up' direction, then enter 360 − heading.">
          <NumberInput value={site.northDeg} min={0} max={359} suffix="°" onChange={(v) => setSite({ northDeg: ((v % 360) + 360) % 360 })} />
          <input type="range" min={0} max={359} value={site.northDeg} onChange={(e) => setSite({ northDeg: +e.target.value })} aria-label="North bearing" />
        </Field>
      </details>
      <p className="muted small">Today: sunrise {st.sunrise ? fmtTime(st.sunrise.getTime(), weather?.timezone) : '—'}, sunset {st.sunset ? fmtTime(st.sunset.getTime(), weather?.timezone) : '—'}{weather ? ` (${weather.timezone})` : ''}, {st.dayLengthH.toFixed(1)} h daylight, noon sun {st.noonElevation.toFixed(0)}°.</p>
    </StatusCard>
  );
}
