// Sun step: 360° sky photos as direct sun measurements at the spots where beds might go.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Site, SkyPhoto } from '../../core/model/types.ts';
import { useGarden } from '../state/garden.tsx';
import { api } from '../api.ts';
import { azElToPixel, classifySky, findSun, headingFromSun, localToUtc, photoSun, readPhotoMeta, type SkyMask } from '../../core/sun/skyphoto.ts';
import { daySamples, growingSeasonDates } from '../../core/sun/samples.ts';
import { horizonProfile, pointDay } from '../../core/sun/spot.ts';
import { leafOn } from '../../core/sun/transmission.ts';
import { sunPosition } from '../../core/sun/solar.ts';
import { latLonToMap } from '../../core/site/geo.ts';
import { lotPolygon } from '../../core/site/lot.ts';
import { fmtDate, mod, uid } from '../../core/shared/util.ts';
import { fmtTime } from '../format.ts';
import { Status } from '../components/Field.tsx';
import { Click } from '../touch.ts';
import type { MapMarker } from './site/useSiteEditor.ts';

const AW = 1440; // analysis resolution (0.25° per pixel)
const AH = 720;
const STORE_W = 4096;

// ---------- pixels (cached per photo) ----------

const pixelCache = new Map<string, Promise<{ rgba: Uint8ClampedArray; img: HTMLImageElement }>>();

function loadPixels(id: string) {
  let p = pixelCache.get(id);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = AW;
        cv.height = AH;
        const ctx = cv.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, AW, AH);
        resolve({ rgba: ctx.getImageData(0, 0, AW, AH).data, img });
      };
      img.onerror = () => reject(new Error('Couldn’t load the photo from the server'));
      img.src = api.photoUrl(id);
    });
    pixelCache.set(id, p);
    p.catch(() => pixelCache.delete(id));
  }
  return p;
}

function usePhotoPixels(id: string | null) {
  const [px, setPx] = useState<{ rgba: Uint8ClampedArray; img: HTMLImageElement } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setPx(null);
    if (!id) return;
    let alive = true;
    loadPixels(id).then((v) => alive && setPx(v), (e) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [id]);
  return { px, err };
}

function computeResult(site: Site, mask: SkyMask, heading: number) {
  const r = photoSun(site, mask, heading);
  return { sunHours: +r.sunHours.toFixed(2), maxSunHours: +r.maxSunHours.toFixed(2), months: r.months.map((v) => +v.toFixed(2)), computedAt: new Date().toISOString() };
}

/** Read, downscale, store and analyse a new panorama. */
async function importPhoto(file: File, site: Site, timeZone?: string): Promise<SkyPhoto> {
  const meta = readPhotoMeta(new Uint8Array(await file.arrayBuffer()));
  const bmp = await createImageBitmap(file);
  if (Math.abs(bmp.width / bmp.height - 2) > 0.05) throw new Error(`${file.name} isn’t a 360° panorama (expected a 2:1 equirectangular image, got ${bmp.width}×${bmp.height}).`);
  const W = Math.min(STORE_W, bmp.width);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = W / 2;
  cv.getContext('2d')!.drawImage(bmp, 0, 0, W, W / 2);
  const id = uid('sky');
  await api.putPhoto(id, cv.toDataURL('image/jpeg', 0.85));

  const a = document.createElement('canvas');
  a.width = AW;
  a.height = AH;
  const actx = a.getContext('2d', { willReadFrequently: true })!;
  actx.drawImage(bmp, 0, 0, AW, AH);
  const rgba = actx.getImageData(0, 0, AW, AH).data;
  bmp.close();

  const takenAt = meta.takenLocal ? localToUtc(meta.takenLocal, { offset: meta.offset, timeZone }).toISOString() : new Date(file.lastModified).toISOString();
  let headingDeg = 0;
  let headingSource: SkyPhoto['headingSource'] = 'unknown';
  if (meta.heading != null) {
    headingDeg = mod(meta.heading, 360);
    headingSource = 'camera';
  }
  // The sun in the shot pins the direction exactly (if its height agrees with the photo's time).
  const sun = findSun(rgba, AW, AH);
  if (sun) {
    const sp = sunPosition(new Date(takenAt), site.lat, site.lon);
    const photoEl = 90 - (sun.v / AH) * 180;
    if (sp.elevation > 2 && Math.abs(photoEl - sp.elevation) < 6) {
      headingDeg = headingFromSun(sun.u, AW, sp.azimuth);
      headingSource = 'sun';
    }
  }
  let x: number | undefined, y: number | undefined;
  if (meta.lat != null && meta.lon != null) {
    const [px, py] = latLonToMap(site, meta.lat, meta.lon);
    const lot = lotPolygon(site);
    const xs = lot.map((p) => p[0]), ys = lot.map((p) => p[1]);
    if (px > Math.min(...xs) - 40 && px < Math.max(...xs) + 40 && py > Math.min(...ys) - 40 && py < Math.max(...ys) + 40) {
      x = +px.toFixed(1);
      y = +py.toFixed(1);
    }
  }
  pixelCache.set(id, Promise.resolve({ rgba, img: await new Promise<HTMLImageElement>((res) => { const im = new Image(); im.onload = () => res(im); im.src = cv.toDataURL('image/jpeg', 0.85); }) }));
  const photo: SkyPhoto = {
    id, name: file.name.replace(/\.[^.]+$/, ''), takenAt, headingDeg: +headingDeg.toFixed(1), headingSource, width: W, height: W / 2,
    ...(meta.lat != null && meta.lon != null ? { gps: { lat: meta.lat, lon: meta.lon } } : {}),
    ...(x != null ? { x, y } : {}),
  };
  if (headingSource !== 'unknown') photo.result = computeResult(site, classifySky(rgba, AW, AH), photo.headingDeg);
  return photo;
}

// ---------- list in the Sun step ----------

export function SkyPhotosPanel({ setMapPick, setMarkers }: { setMapPick: (fn: ((x: number, y: number) => void) | null, hint?: string) => void; setMarkers: (m: MapMarker[] | null) => void }) {
  const { garden, update, server, weather } = useGarden();
  const site = garden.site;
  const photos = site.skyPhotos ?? [];
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const setPhotos = (fn: (ps: SkyPhoto[]) => SkyPhoto[]) => update((g) => ({ ...g, site: { ...g.site, skyPhotos: fn(g.site.skyPhotos ?? []) } }));
  const patch = (id: string, p: Partial<SkyPhoto>) => setPhotos((ps) => ps.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const markersKey = JSON.stringify(photos.map((p) => [p.x, p.y, p.result?.sunHours, p.id === open]));
  useEffect(() => {
    setMarkers(photos.filter((p) => p.x != null).map((p) => ({ x: p.x!, y: p.y!, label: p.result ? `${p.result.sunHours.toFixed(1)}h` : '?', active: p.id === open })));
    return () => setMarkers(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markersKey]);

  if (!server) return <p className="small muted">Sky photos are stored on the Jardin server — start it with <code>npm start</code>.</p>;

  const add = async (files: FileList) => {
    setErr(null);
    for (const f of Array.from(files)) {
      setBusy(`Reading ${f.name}…`);
      try {
        const p = await importPhoto(f, site, weather?.timezone);
        setPhotos((ps) => [...ps, p]);
      } catch (e: any) {
        setErr(e.message);
      }
    }
    setBusy(null);
  };
  const place = (p: SkyPhoto) => {
    setOpen(null);
    setMapPick((x, y) => {
      patch(p.id, { x: +x.toFixed(1), y: +y.toFixed(1) });
      setMapPick(null);
    }, `${Click} where you stood for “${p.name}”`);
  };
  const current = photos.find((p) => p.id === open) ?? null;

  return (
    <div className="sky-photos">
      <p className="small">Stand where you’d put a bed, hold a 360° camera level at about bed height and take a photo. Jardin finds the open sky, works out which way the camera faced (from the sun, if it’s in the shot) and counts the hours of direct sun — a real measurement for that spot.</p>
      <div className="row gap wrap">
        <button onClick={() => fileRef.current?.click()} disabled={!!busy}>{busy ?? 'Add 360° photos'}</button>
        <input ref={fileRef} type="file" accept="image/jpeg" multiple hidden onChange={(e) => { if (e.target.files?.length) add(e.target.files); e.target.value = ''; }} />
      </div>
      {err && <Status tone="warning">{err}</Status>}
      {photos.length > 0 && (
        <ul className="sky-list">
          {photos.map((p) => (
            <li key={p.id}>
              <button className="sky-row" onClick={() => setOpen(p.id)}>
                <img src={api.photoUrl(p.id)} alt="" loading="lazy" />
                <span className="grow">
                  <b>{p.name}</b>
                  <span className="muted small block">{p.takenAt ? fmtDate(new Date(p.takenAt), { month: 'short', day: 'numeric', year: 'numeric' }) : 'date unknown'}</span>
                  <span className="small block">
                    {p.result ? <><b>{p.result.sunHours.toFixed(1)} h</b> of sun a day</> : <span className="warn-ink">Set which way it faced</span>}
                    {p.x == null && <span className="warn-ink"> · not on the map</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {current && (
        <PhotoInspector
          photo={current}
          onClose={() => setOpen(null)}
          onChange={(p) => patch(current.id, p)}
          onPlace={() => place(current)}
          onDelete={() => {
            if (!confirm(`Delete the photo “${current.name}”?`)) return;
            api.deletePhoto(current.id).catch(() => {});
            setPhotos((ps) => ps.filter((x) => x.id !== current.id));
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

// ---------- inspector ----------

const PATHS: { label: string; md: [number, number]; color: string }[] = [
  { label: 'Jun 21', md: [5, 21], color: '#ff9f1c' },
  { label: 'Mar / Sep 20', md: [2, 20], color: '#ffe066' },
  { label: 'Dec 21', md: [11, 21], color: '#7ec8ff' },
];
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function PhotoInspector({ photo, onClose, onChange, onPlace, onDelete }: {
  photo: SkyPhoto;
  onClose: () => void;
  onChange: (p: Partial<SkyPhoto>) => void;
  onPlace: () => void;
  onDelete: () => void;
}) {
  const { garden, weather, shadeSite } = useGarden();
  const site = garden.site;
  const tz = weather?.timezone;
  const { px, err } = usePhotoPixels(photo.id);
  const mask = useMemo(() => (px ? classifySky(px.rgba, AW, AH, photo.threshold) : null), [px, photo.threshold]);
  const sunSpot = useMemo(() => (px ? findSun(px.rgba, AW, AH) : null), [px]);
  const [showMask, setShowMask] = useState(true);
  const [showModel, setShowModel] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);
  const cvRef = useRef<HTMLCanvasElement>(null);
  const [boxW, setBoxW] = useState(800);
  const heading = photo.headingDeg;
  const known = photo.headingSource !== 'unknown';

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Recompute the result when the direction or sky cut-off changes.
  useEffect(() => {
    if (!mask || !known) return;
    const t = setTimeout(() => {
      const r = computeResult(site, mask, heading);
      const old = photo.result;
      if (!old || Math.abs(old.sunHours - r.sunHours) > 0.05 || Math.abs(old.maxSunHours - r.maxSunHours) > 0.05) onChange({ result: r });
    }, 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mask, heading, known, site.lat, site.lon]);

  // What the shade model (scan or traced shapes) predicts at the same spot.
  const model = useMemo(() => {
    if (photo.x == null || photo.y == null) return null;
    const dates = growingSeasonDates(site, new Date().getFullYear(), 4);
    const hours = dates.reduce((s, d) => s + pointDay(shadeSite, photo.x!, photo.y!, 3, d, 20).sunHours, 0) / dates.length;
    const skyline = horizonProfile(shadeSite, photo.x, photo.y, 3, dates[1], 2);
    return { hours, skyline };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.x, photo.y, site.obstacles, site.shadeSource, shadeSite.scan, site.northDeg]);

  const sunHeading = useMemo(() => {
    if (!sunSpot || !photo.takenAt) return null;
    const sp = sunPosition(new Date(photo.takenAt), site.lat, site.lon);
    return sp.elevation > 2 ? headingFromSun(sunSpot.u, AW, sp.azimuth) : null;
  }, [sunSpot, photo.takenAt, site.lat, site.lon]);

  // Draw
  const W = Math.max(280, boxW);
  const H = W / 2;
  useEffect(() => {
    const cv = cvRef.current;
    if (!cv || !px) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(px.img, 0, 0, W, H);
    if (showMask && mask) {
      const off = document.createElement('canvas');
      off.width = AW;
      off.height = AH / 2;
      const octx = off.getContext('2d')!;
      const im = octx.createImageData(AW, AH / 2);
      for (let i = 0; i < AW * (AH / 2); i++) if (!mask.sky[i]) im.data.set([150, 20, 40, 120], i * 4);
      octx.putImageData(im, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(off, 0, 0, W, H / 2);
    }
    const xy = (az: number, el: number) => {
      const [u, v] = azElToPixel(az, el, heading, W, H);
      return [u, v] as const;
    };
    // Horizon and compass
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H / 2);
    ctx.lineTo(W, H / 2);
    ctx.stroke();
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    COMPASS.forEach((c, i) => {
      const [u] = xy(i * 45, 0);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(u - 13, H / 2 + 4, 26, 16);
      ctx.fillStyle = c === 'S' || c === 'N' ? '#ffd23f' : '#fff';
      ctx.fillText(c, u, H / 2 + 16);
    });
    const polyline = (pts: (readonly [number, number])[], color: string, width: number, dash: number[] = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      pts.forEach(([u, v], i) => (i && Math.abs(u - pts[i - 1][0]) < W / 2 ? ctx.lineTo(u, v) : ctx.moveTo(u, v)));
      ctx.stroke();
      ctx.setLineDash([]);
    };
    // Model skyline
    if (showModel && model) polyline(model.skyline.map((s) => xy(s.az, s.horizon)), 'rgba(80, 230, 255, 0.95)', 2, [5, 4]);
    // Sun paths with hour marks
    if (known) {
      const year = new Date().getFullYear();
      for (const p of PATHS) {
        const d = new Date(year, p.md[0], p.md[1], 12);
        const pts = daySamples(site, d, 5).map((s) => xy(s.az, s.el));
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 3;
        polyline(pts, p.color, 2.5);
        ctx.shadowBlur = 0;
        const day = d.toISOString().slice(0, 10);
        for (let hr = 5; hr <= 20; hr++) {
          const t = tz ? localToUtc(`${day}T${String(hr).padStart(2, '0')}:00:00`, { timeZone: tz }) : new Date(year, p.md[0], p.md[1], hr);
          const sp = sunPosition(t, site.lat, site.lon);
          if (sp.elevation <= 0) continue;
          const [u, v] = xy(sp.azimuth, sp.elevation);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(u, v, 3, 0, Math.PI * 2);
          ctx.fill();
          if (p.md[0] === 5 && hr % 2 === 0) {
            ctx.fillStyle = '#fff';
            ctx.font = '600 10px system-ui, sans-serif';
            ctx.fillText(fmtTime(t.getTime(), tz).replace(':00', ''), u, v - 7);
          }
        }
      }
    }
    if (sunSpot) {
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc((sunSpot.u / AW) * W, (sunSpot.v / AH) * H, 9, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [px, mask, showMask, showModel, model, heading, known, W, H, site, tz, sunSpot]);

  // Same leaf-on window the shade model uses (from the frost dates).
  const leafless = !!photo.takenAt && !leafOn(site, new Date(photo.takenAt));
  const r = photo.result;
  const sourceLabel = { camera: 'from the camera’s compass', sun: 'from the sun in the photo', manual: 'set by hand', unknown: 'not set yet' }[photo.headingSource];

  return (
    <div className="sky-modal" role="dialog" aria-modal="true" aria-label={`Sky photo ${photo.name}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sky-sheet">
        <div className="card-head">
          <h3>{photo.name}</h3>
          <button className="link" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <p className="small muted">
          {photo.takenAt ? <>Taken {fmtDate(new Date(photo.takenAt), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}, {fmtTime(Date.parse(photo.takenAt), tz)}. </> : null}
          {photo.x == null ? <span className="warn-ink">Not on the map yet. </span> : null}
          {leafless && 'Taken while trees were bare — summer sun will be lower wherever branches are in the way. '}
        </p>
        <div ref={boxRef} className="sky-canvas-box">
          {err ? <Status tone="critical">{err}</Status> : !px ? <p className="muted small">Loading the photo…</p> : <canvas ref={cvRef} style={{ width: W, height: H }} />}
        </div>
        <div className="sky-legend small">
          {PATHS.map((p) => <span key={p.label}><span className="legend-swatch" style={{ background: p.color }} />{p.label}</span>)}
          {model && <span><span className="legend-swatch" style={{ background: 'rgb(80,230,255)' }} />model skyline ({site.shadeSource === 'lidar' ? 'laser scan' : 'traced shapes'})</span>}
          <span><span className="legend-swatch" style={{ background: 'rgba(150,20,40,0.6)' }} />not sky</span>
        </div>

        <div className="sky-grid">
          <section>
            <h4>Result</h4>
            {r && known ? (
              <>
                <p className="sky-big"><b>{r.sunHours.toFixed(1)} h</b> of direct sun a day <span className="muted small">(growing season, of {r.maxSunHours.toFixed(1)} h possible)</span></p>
                {model && <p className="small">The {site.shadeSource === 'lidar' ? 'laser-scan' : 'traced-shape'} model says <b>{model.hours.toFixed(1)} h</b> here.</p>}
                <div className="sky-months" aria-label="Sun hours by month">
                  {r.months.map((h, i) => (
                    <div key={i} title={`${new Date(2026, i, 1).toLocaleDateString(undefined, { month: 'long' })} 21: ${h.toFixed(1)} h`}>
                      <span style={{ height: `${Math.min(100, (h / 14) * 100)}%` }} />
                      <i>{new Date(2026, i, 1).toLocaleDateString(undefined, { month: 'narrow' })}</i>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="small warn-ink">Set which way the camera faced to get a result.</p>
            )}
          </section>
          <section>
            <h4>Direction</h4>
            <p className="small">Centre of the photo faces <b>{Math.round(heading)}°</b> ({COMPASS[Math.round(heading / 45) % 8]}) — {sourceLabel}.</p>
            <input type="range" min={0} max={359} value={Math.round(heading)} aria-label="Direction the photo's centre faces" className="full"
              onChange={(e) => onChange({ headingDeg: +e.target.value, headingSource: 'manual' })} />
            <div className="row gap wrap">
              {sunHeading != null && photo.headingSource !== 'sun' && <button className="small" onClick={() => onChange({ headingDeg: +sunHeading.toFixed(1), headingSource: 'sun' })}>Use the sun in the photo</button>}
              <span className="small muted">{showModel && model ? 'Turn until the dashed skyline lines up with the trees and roofs.' : 'Turn until N/S line up with the real directions.'}</span>
            </div>
          </section>
          <section>
            <h4>What counts as sky</h4>
            <input type="range" min={20} max={250} value={photo.threshold ?? mask?.auto ?? 128} aria-label="Sky cut-off" className="full"
              onChange={(e) => onChange({ threshold: +e.target.value })} />
            <div className="row gap wrap small">
              <span className="muted">Left: more counts as sky · right: less.</span>
              {photo.threshold != null && <button className="link small" onClick={() => onChange({ threshold: undefined })}>Automatic</button>}
            </div>
            <label className="row gap small"><input type="checkbox" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} /> Tint what isn’t sky</label>
            <label className="row gap small"><input type="checkbox" checked={showModel} onChange={(e) => setShowModel(e.target.checked)} disabled={!model} /> Show the model’s skyline</label>
          </section>
        </div>
        <div className="row gap wrap sky-actions">
          <button onClick={onPlace}>{photo.x == null ? 'Place on the map' : 'Move on the map'}</button>
          <button className="danger" onClick={onDelete}>Delete photo</button>
        </div>
      </div>
    </div>
  );
}
