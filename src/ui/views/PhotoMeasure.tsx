// Measure obstacle heights from an oblique photo (Google Earth 3D, a drone, a photo from an
// upstairs window). Match ≥ 4 ground points photo ↔ map, then click tops.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Obstacle, Pt } from '../../core/types.ts';
import { useGarden } from '../store.tsx';
import { useElementWidth, useThemeVersion } from '../hooks.ts';
import { fileToDataUrl, useImage } from '../image.ts';
import { heightAt, mapToPhoto, photoToGround, solveCamera, type Vec2 } from '../../core/photogrammetry.ts';
import { cssVar } from '../sunColors.ts';
import { Status } from '../components/Field.tsx';
import { bedCorners, type BedShape } from '../../core/bedgeo.ts';

export interface MapMarker {
  x: number;
  y: number;
  label: string;
  active?: boolean;
}

type Mode = { kind: 'idle' } | { kind: 'pair-photo' } | { kind: 'pair-map'; px: Vec2 } | { kind: 'base' } | { kind: 'top' } | { kind: 'crown' };

interface Pair {
  px: Vec2;
  map: Vec2;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Snap a map click to the nearest building corner / bed corner within 2.5 ft. */
function snap(x: number, y: number, obstacles: Obstacle[], beds: BedShape[]): Vec2 {
  const cands: Pt[] = [];
  for (const o of obstacles) if (o.kind === 'building') cands.push(...o.points);
  for (const b of beds) cands.push(...bedCorners(b));
  let best: Vec2 = [x, y];
  let bd = 2.5;
  for (const [cx, cy] of cands) {
    const d = Math.hypot(cx - x, cy - y);
    if (d < bd) {
      bd = d;
      best = [cx, cy];
    }
  }
  return best;
}

export function PhotoMeasure({ selId, onSelect, setMapPick, setMarkers, onClose }: {
  selId: string | null;
  onSelect: (id: string) => void;
  setMapPick: (fn: ((x: number, y: number) => void) | null) => void;
  setMarkers: (m: MapMarker[] | null) => void;
  onClose: () => void;
}) {
  const { garden, update } = useGarden();
  const site = garden.site;
  const [photo, setPhoto] = useState<string | null>(null);
  const img = useImage(photo ?? undefined);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [base, setBase] = useState<Vec2 | null>(null); // ground point (map ft) chosen for the current obstacle
  const [top, setTop] = useState<Vec2 | null>(null); // photo px
  const [crown, setCrown] = useState<Vec2 | null>(null); // photo px
  const [hover, setHover] = useState<Vec2 | null>(null);
  const [busy, setBusy] = useState(false);
  const [wrapRef, width] = useElementWidth<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeV = useThemeVersion();

  const obstacle = site.obstacles.find((o) => o.id === selId && o.kind !== 'fence') as Exclude<Obstacle, { kind: 'fence' }> | undefined;
  const cam = useMemo(() => (img && pairs.length >= 4 ? solveCamera(pairs, img.naturalWidth, img.naturalHeight) : null), [img, pairs]);
  const camOk = cam?.ok ? cam : null;

  // Reset per-obstacle clicks when the selection changes.
  useEffect(() => {
    setBase(null);
    setTop(null);
    setCrown(null);
  }, [selId]);

  const baseMap: Vec2 | null = base ?? (obstacle ? (obstacle.kind === 'tree' ? [obstacle.x, obstacle.y] : null) : null);
  const measured = camOk && baseMap && top ? heightAt(camOk, baseMap, top) : null;
  const measuredCrown = camOk && baseMap && crown ? heightAt(camOk, baseMap, crown) : null;

  // Map markers + map-click hook for the pairing step.
  useEffect(() => {
    const ms: MapMarker[] = pairs.map((p, i) => ({ x: p.map[0], y: p.map[1], label: String(i + 1) }));
    if (base) ms.push({ x: base[0], y: base[1], label: 'B', active: true });
    setMarkers(ms.length ? ms : null);
  }, [pairs, base]);
  useEffect(() => {
    if (mode.kind === 'pair-map') {
      setMapPick((x, y) => {
        const m = snap(x, y, site.obstacles, garden.beds);
        setPairs((ps) => [...ps, { px: mode.px, map: [round1(m[0]), round1(m[1])] }]);
        setMode({ kind: 'pair-photo' });
      });
    } else setMapPick(null);
  }, [mode, site.obstacles, garden.beds]);
  useEffect(() => () => {
    setMapPick(null);
    setMarkers(null);
  }, []);

  const scale = img && width ? width / img.naturalWidth : 1;
  const ch = img ? img.naturalHeight * scale : 0;

  // ---------- drawing ----------
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !img || !width) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(width * dpr);
    cv.height = Math.round(ch * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    ctx.drawImage(img, 0, 0);
    const px = (n: number) => n / scale; // screen px → image px
    const accent = cssVar('--series-1');
    const model = cssVar('--sun');
    const ink = '#ffffff';
    const dotAt = (p: Vec2, label: string, color: string) => {
      ctx.beginPath();
      ctx.arc(p[0], p[1], px(9), 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = px(2);
      ctx.strokeStyle = '#0b0b0b';
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.font = `700 ${px(11)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, p[0], p[1] + px(0.5));
    };
    pairs.forEach((p, i) => {
      dotAt(p.px, String(i + 1), accent);
      if (camOk) {
        // Where the solved camera puts that map point: should sit on the dot.
        const [u, v] = mapToPhoto(camOk, p.map[0], p.map[1], 0);
        ctx.strokeStyle = cssVar('--critical');
        ctx.lineWidth = px(1.5);
        ctx.beginPath();
        ctx.moveTo(u - px(5), v - px(5));
        ctx.lineTo(u + px(5), v + px(5));
        ctx.moveTo(u + px(5), v - px(5));
        ctx.lineTo(u - px(5), v + px(5));
        ctx.stroke();
      }
    });
    if (mode.kind === 'pair-map') dotAt(mode.px, String(pairs.length + 1), cssVar('--warning'));

    // Model overlay for the selected obstacle: footprint on the ground + its modelled top.
    if (camOk && obstacle) {
      const line = (pts: Vec2[], close: boolean, color: string, w: number, dash: number[] = []) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = px(w);
        ctx.setLineDash(dash.map(px));
        ctx.beginPath();
        pts.forEach(([u, v], i) => (i ? ctx.lineTo(u, v) : ctx.moveTo(u, v)));
        if (close) ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
      };
      if (obstacle.kind === 'building') {
        const g = obstacle.points.map(([x, y]) => mapToPhoto(camOk, x, y, 0));
        const r = obstacle.points.map(([x, y]) => mapToPhoto(camOk, x, y, obstacle.heightFt));
        line(g, true, model, 2, [6, 4]);
        line(r, true, model, 2.5);
        g.forEach((p, i) => line([p, r[i]], false, model, 1, [3, 3]));
      } else {
        const ring = (z: number) => Array.from({ length: 36 }, (_, i) => mapToPhoto(camOk, obstacle.x + obstacle.canopyRadiusFt * Math.cos((i * Math.PI) / 18), obstacle.y + obstacle.canopyRadiusFt * Math.sin((i * Math.PI) / 18), z));
        line(ring(0), true, model, 1.5, [6, 4]);
        line(ring((obstacle.heightFt + obstacle.trunkHeightFt) / 2), true, model, 1.5);
        line([mapToPhoto(camOk, obstacle.x, obstacle.y, 0), mapToPhoto(camOk, obstacle.x, obstacle.y, obstacle.heightFt)], false, model, 2.5);
        const tick = mapToPhoto(camOk, obstacle.x, obstacle.y, obstacle.trunkHeightFt);
        line([[tick[0] - px(8), tick[1]], [tick[0] + px(8), tick[1]]], false, model, 2);
      }
    }
    if (camOk && baseMap) {
      const b = mapToPhoto(camOk, baseMap[0], baseMap[1], 0);
      dotAt(b, 'B', cssVar('--good'));
      for (const [p, lab] of [[top, 'T'], [crown, 'C']] as const) {
        if (!p) continue;
        ctx.strokeStyle = cssVar('--good');
        ctx.lineWidth = px(2);
        ctx.beginPath();
        ctx.moveTo(b[0], b[1]);
        ctx.lineTo(p[0], p[1]);
        ctx.stroke();
        dotAt(p, lab, cssVar('--good'));
      }
    }

    // Loupe: 3× magnifier in the corner away from the cursor.
    if (hover) {
      const R = px(70);
      const z = 3;
      const lx = hover[0] < img.naturalWidth / 2 ? img.naturalWidth - R - px(10) : R + px(10);
      const ly = R + px(10);
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, R, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, hover[0] - R / z, hover[1] - R / z, (2 * R) / z, (2 * R) / z, lx - R, ly - R, 2 * R, 2 * R);
      ctx.strokeStyle = '#ff2d55';
      ctx.lineWidth = px(1);
      ctx.beginPath();
      ctx.moveTo(lx - R, ly);
      ctx.lineTo(lx + R, ly);
      ctx.moveTo(lx, ly - R);
      ctx.lineTo(lx, ly + R);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = px(2);
      ctx.beginPath();
      ctx.arc(lx, ly, R, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [img, width, ch, scale, pairs, mode, camOk, obstacle, baseMap?.[0], baseMap?.[1], top, crown, hover, themeV]);

  const toImg = (e: React.PointerEvent): Vec2 => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale];
  };

  const onClick = (e: React.PointerEvent) => {
    const p = toImg(e);
    if (mode.kind === 'pair-photo') setMode({ kind: 'pair-map', px: p });
    else if (mode.kind === 'base' && camOk) {
      const g = photoToGround(camOk, p);
      setBase([round1(g[0]), round1(g[1])]);
      setMode({ kind: 'top' });
    } else if (mode.kind === 'top') {
      setTop(p);
      setMode({ kind: 'idle' });
    } else if (mode.kind === 'crown') {
      setCrown(p);
      setMode({ kind: 'idle' });
    }
  };

  const apply = () => {
    if (!obstacle || measured == null) return;
    const h = Math.round(measured);
    update((g) => ({
      ...g,
      site: {
        ...g.site,
        obstacles: g.site.obstacles.map((o) => {
          if (o.id !== obstacle.id || o.kind === 'fence') return o;
          const next = { ...o, heightFt: h, source: 'photo' as const, review: undefined };
          if (next.kind === 'tree') {
            const trunk = measuredCrown != null ? Math.round(measuredCrown) : next.trunkHeightFt;
            next.trunkHeightFt = Math.max(0, Math.min(h - 2, trunk));
          }
          return next;
        }),
      },
    }));
    setTop(null);
    setCrown(null);
  };

  const measurable = site.obstacles.filter((o) => o.kind !== 'fence');
  const hint =
    mode.kind === 'pair-photo' ? `Click ground point ${pairs.length + 1} on the photo (a house corner where it meets the ground, a driveway or bed corner).`
    : mode.kind === 'pair-map' ? `Now click the same spot on the map above (snaps to building and bed corners).`
    : mode.kind === 'base' ? 'Click the point on the photo where it meets the ground (e.g. the bottom of a house corner or the trunk).'
    : mode.kind === 'top' ? 'Click the very top on the photo (treetop, roof ridge or eave above the base).'
    : mode.kind === 'crown' ? 'Click the lowest branches (bottom of the crown) on the photo.'
    : null;

  return (
    <section className="card photo-measure">
      <div className="row between">
        <h3>Measure heights from a photo</h3>
        <button className="link" onClick={onClose} aria-label="Close photo measurement">✕</button>
      </div>
      {!photo ? (
        <>
          <p className="muted small">
            Use a tilted 3D view of your yard — Google Earth / Google Maps 3D tilted 35–65°, a drone shot, or a photo from an upstairs window. Crop out on-screen controls. You'll match at least 4 ground points with the map, then click treetops and rooflines.
          </p>
          <label className="file-btn">
            <input type="file" accept="image/*" disabled={busy} onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setBusy(true);
              try {
                setPhoto(await fileToDataUrl(f, 2400));
                setPairs([]);
                setMode({ kind: 'pair-photo' });
              } finally {
                setBusy(false);
              }
            }} />
            <span>{busy ? 'Loading…' : 'Choose photo…'}</span>
          </label>
        </>
      ) : (
        <>
          <div className="row gap wrap">
            <b className="small">1 · Match ground points</b>
            <span className="small muted">{pairs.length} matched{pairs.length < 4 ? ` — need ${4 - pairs.length} more` : ''}</span>
            <button className="small" onClick={() => setMode({ kind: 'pair-photo' })} disabled={mode.kind === 'pair-photo' || mode.kind === 'pair-map'}>Add point</button>
            <button className="small" disabled={!pairs.length} onClick={() => { setPairs((p) => p.slice(0, -1)); setMode({ kind: 'idle' }); }}>Undo last</button>
            <button className="small" onClick={() => { setPairs([]); setMode({ kind: 'pair-photo' }); }}>Clear</button>
            <button className="small danger" onClick={() => { setPhoto(null); setPairs([]); setMode({ kind: 'idle' }); }}>Remove photo</button>
          </div>
          {cam && !cam.ok && <Status tone="warning">{cam.reason}</Status>}
          {camOk && (
            <p className="small tabular">
              <Status tone={camOk.rmsPx < 4 ? 'good' : camOk.rmsPx < 12 ? 'warning' : 'critical'}>
                Camera solved: looking down {camOk.lookDownDeg.toFixed(0)}°, {Math.round(camOk.position.heightFt)} ft up · fit error {camOk.rmsPx.toFixed(1)} px
              </Status>
              {camOk.rmsPx >= 12 && <span className="muted"> — a point is probably mismatched; red ✕ marks should sit on the blue dots.</span>}
              {pairs.length === 4 && <span className="muted"> Add a 5th–6th point to check the fit.</span>}
            </p>
          )}
          {camOk && (
            <div className="row gap wrap">
              <b className="small">2 · Measure</b>
              <select value={obstacle?.id ?? ''} onChange={(e) => onSelect(e.target.value)} aria-label="Obstacle to measure">
                <option value="" disabled>Choose a tree or building…</option>
                {measurable.map((o) => (
                  <option key={o.id} value={o.id}>{o.kind === 'tree' ? '🌳' : '⌂'} {o.name} — {o.heightFt} ft</option>
                ))}
              </select>
              {obstacle && (
                <>
                  <button className="small" onClick={() => { setTop(null); setMode({ kind: 'base' }); }}>{obstacle.kind === 'tree' ? 'Set base (optional)' : 'Click base'}</button>
                  <button className="small primary" disabled={!baseMap} onClick={() => setMode({ kind: 'top' })}>Click top</button>
                  {obstacle.kind === 'tree' && <button className="small" disabled={!baseMap} onClick={() => setMode({ kind: 'crown' })}>Click crown bottom</button>}
                </>
              )}
            </div>
          )}
          {camOk && obstacle && (
            <p className="small">
              <span className="legend-swatch" style={{ background: 'var(--sun)' }} /> Yellow = the model at its current {obstacle.heightFt} ft.
              {obstacle.kind === 'tree' && !base && ' Base defaults to the tree’s map position (trunks are usually hidden under the crown).'}
              {obstacle.kind === 'building' && !base && ' Click a ground-level corner first, then the roof directly above it.'}
              {measured != null && (
                <>
                  {' '}<b className="tabular">Measured {Math.round(measured)} ft</b>
                  {measuredCrown != null && <span className="tabular">, crown from {Math.round(measuredCrown)} ft</span>}
                  {' '}<button className="small primary" onClick={apply} disabled={measured <= 0}>Apply to {obstacle.name}</button>
                </>
              )}
            </p>
          )}
          {hint && <p className="small hint-bar" role="status">{hint}</p>}
          <div ref={wrapRef} className="photo-wrap">
            {img && (
              <canvas
                ref={canvasRef}
                style={{ width, height: ch, cursor: mode.kind === 'idle' ? 'default' : 'crosshair', touchAction: 'none' }}
                onPointerDown={onClick}
                onPointerMove={(e) => setHover(mode.kind === 'idle' ? null : toImg(e))}
                onPointerLeave={() => setHover(null)}
                aria-label="Photo for height measurement"
              />
            )}
          </div>
          <p className="muted small">Points and the photo are kept only while this page is open. Heights apply to the map immediately (undo with Ctrl+Z).</p>
        </>
      )}
    </section>
  );
}
