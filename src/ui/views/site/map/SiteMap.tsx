// The flat map: the yard on an aerial photo, with its sun, its shade and everything standing on it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEG } from '../../../../core/shared/util.ts';
import { bedToMap } from '../../../../core/site/bedgeo.ts';
import { siteAnchor } from '../../../../core/site/geo.ts';
import { inLot } from '../../../../core/site/lot.ts';
import { thingAt } from '../../../../core/site/pick.ts';
import { chooseZoom, contourSegments, IMAGERY_ATTRIBUTION, tilesForView } from '../../../../core/site/tiles.ts';
import { sampleMap } from '../../../../core/sun/placement.ts';
import { sunCategory } from '../../../../core/sun/sunmap.ts';
import { useElementSize, useThemeVersion } from '../../../hooks.ts';
import { useImage } from '../../../image.ts';
import { useTiles } from '../../../imagery.ts';
import { loadPref, savePref } from '../../../prefs.ts';
import { useGarden } from '../../../state/garden.tsx';
import { Click, isNarrow } from '../../../touch.ts';
import { moveFocus } from '../moveFocus.ts';
import { STEP_TOOLS, TOOL_INFO } from '../tools.ts';
import { useShadeNow } from '../useShadeNow.ts';
import type { SiteEditor } from '../useSiteEditor.ts';
import { ViewSwitch } from '../ViewSwitch.tsx';
import { scanPicture } from './heat.ts';
import { MapLegend } from './MapLegend.tsx';
import { paintGround, type SunPaint } from './paintGround.ts';
import { paintOverlay } from './paintOverlay.ts';
import { paintThings, type TurnHandle } from './paintThings.ts';
import { createPen } from './pen.ts';
import { useMapPointer, type Outline } from './useMapPointer.ts';
import { useMapView } from './useMapView.ts';

const SCALES = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000];

export function SiteMap({ editor }: { editor: SiteEditor }) {
  const { garden, update, sun, lidar } = useGarden();
  const { site, beds } = garden;
  const { step, tool, setTool, selected, focusId, ghosts, markers, candidates, measure, inspect, mapPick, sunMode, sunStyle, scanOverlay } = editor;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [paneRef, pane] = useElementSize<HTMLDivElement>();
  const theme = useThemeVersion();
  const [photoOn, setPhotoOn] = useState(() => loadPref('photo', true));
  const [legendOpen, setLegendOpen] = useState(() => !isNarrow());
  const found = useMemo(() => (ghosts ?? []).map((g) => g.obstacle), [ghosts]);
  const { view, bounds, setView, fit, zoomBy } = useMapView(canvas, pane, site, step, found);

  const showSun = step === 'sun' || step === 'beds';
  const sunMap = step === 'beds' ? sun.season : sun.map;
  const shade = useShadeNow(editor, step === 'sun' && sunMode === 'shadow');
  const sunPaint = useMemo<SunPaint | null>(() => {
    if (shade) return { kind: 'now', ...shade, sunUp: shade.sample.el > 0 };
    return showSun && sunMode === 'avg' && sunMap ? { kind: sunStyle, map: sunMap } : null;
  }, [shade, showSun, sunMode, sunMap, sunStyle]);
  const contours = useMemo(() => {
    if (!showSun || sunMode === 'shadow' || !sunMap) return null;
    const at = (hours: number) => contourSegments(sunMap.sunHours, sunMap.cols, sunMap.rows, sunMap.cellFt, hours, sunMap.blocked);
    return { six: at(6), four: at(4) };
  }, [showSun, sunMode, sunMap]);

  /** Beds can be turned where they can be moved. */
  const turn = useMemo<TurnHandle | null>(() => {
    const bed = step === 'beds' && tool === 'select' && !mapPick && editor.bed;
    if (!bed) return null;
    const base = bedToMap(bed, bed.widthFt / 2, 0);
    const angle = (bed.rotDeg ?? 0) * DEG;
    const length = 28 / view.s;
    return { bed, base, knob: [base[0] + Math.sin(angle) * length, base[1] - Math.cos(angle) * length] };
  }, [step, tool, mapPick, editor.bed, view.s]);
  const outline = useMemo<Outline | null>(() => {
    if (tool !== 'select') return null;
    if (step === 'yard') return site.boundary ? { target: 'lot', points: site.boundary } : null;
    const o = editor.obstacle;
    return (step === 'trees' || step === 'heights') && o?.kind === 'building' ? { target: { building: o.id }, points: o.points } : null;
  }, [tool, step, site.boundary, editor.obstacle]);

  const pointer = useMapPointer({ canvas, garden, update, editor, view, setView, outline, turn });
  const { draft, trace, hover, photoDrag, turning } = pointer;

  const dpr = window.devicePixelRatio || 1;
  const tiles = useMemo(() => {
    if (!photoOn || !pane.w) return [];
    const a = siteAnchor(site);
    const placed = photoDrag ? { ...site, geo: { ...a, x: a.x + photoDrag.dx, y: a.y + photoDrag.dy } } : site;
    const zoom = chooseZoom(site.lat, view.s * dpr);
    const at = (z: number) => tilesForView(placed, bounds.x0, bounds.y0, bounds.x1, bounds.y1, z);
    // Coarser tiles underneath fill in while the sharp ones load.
    return [...at(Math.max(3, zoom - 2)), ...at(zoom)];
  }, [photoOn, pane.w, site, photoDrag, bounds, view.s, dpr]);
  const { get: tileImage, version: tilesVersion } = useTiles(tiles.map((t) => t.url));
  const plan = useImage(site.underlay?.dataUrl);
  const scan = useMemo(() => (scanOverlay && step === 'trees' && lidar.hf ? { hf: lidar.hf, picture: scanPicture(lidar.hf) } : null), [scanOverlay, step, lidar.hf]);
  const tracePointer = trace ? hover : null;

  useEffect(() => {
    const el = canvas.current;
    if (!el || !pane.w) return;
    el.width = Math.round(pane.w * dpr);
    el.height = Math.round(pane.h * dpr);
    const ctx = el.getContext('2d')!;
    ctx.fillStyle = photoOn ? '#262a25' : getComputedStyle(el).getPropertyValue('--surface-2');
    ctx.fillRect(0, 0, el.width, el.height);
    ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.ox, dpr * view.oy);
    const pen = createPen(ctx, view, photoOn);
    paintGround(pen, { site, step, tiles, tileImage, plan, scan, sun: sunPaint, contours, bounds, tracing: !!trace });
    paintThings(pen, { site, beds, step, selected, focusId, turn, turning, bounds });
    const sunAt = shade && shade.sample.el > 0 ? shade.sample : null;
    paintOverlay(pen, { site, tool, focusId, candidates, ghosts, markers, draft, measure, inspect, sunAt, trace, pointer: tracePointer, outline: outline?.points ?? null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pane.w, pane.h, dpr, view, bounds, photoOn, theme, site, beds, step, tiles, tilesVersion, plan, scan, sunPaint, contours, selected, focusId, turn, turning, tool, candidates, ghosts, markers, draft, measure, inspect, shade, trace, tracePointer, outline]);

  const readout = () => {
    if (!hover || pointer.busy || tool !== 'select' || step === 'yard') return null;
    const ref = thingAt(garden, hover.x, hover.y, 6 / view.s);
    const o = site.obstacles.find((x) => x.id === ref?.id);
    if (o) return `${o.name} · ${o.heightFt} ft tall${o.review ? ' · height not checked' : ''}`;
    const b = beds.find((x) => x.id === ref?.id);
    if (b) return `${b.name} · ${b.widthFt}×${b.lengthFt} ft${b.analysis ? ` · ${b.analysis.sunHours.toFixed(1)} h sun` : ''}`;
    if (!showSun || sunMode !== 'avg' || !sunMap || !inLot(site, hover.x, hover.y)) return null;
    const hours = sampleMap(sunMap, 'sunHours', hover.x, hover.y);
    return `${hours.toFixed(1)} h of direct sun a day · ${sunCategory(hours).label}`;
  };
  const text = readout();
  const scaleFt = SCALES.find((ft) => ft * view.s >= 60) ?? 1000;
  const movingPhoto = step === 'yard' && !site.boundary;

  return (
    <div className="map-pane" ref={paneRef}>
      <canvas ref={canvas} style={{ width: pane.w, height: pane.h, cursor: pointer.cursor, touchAction: 'none' }} role="img" aria-label="Map of your yard" {...pointer.handlers} />
      <div className="map-float map-tools" role="toolbar" aria-label="Map tools" onKeyDown={moveFocus}>
        {STEP_TOOLS[step].map((t) => (
          <button key={t} className={tool === t ? 'active' : ''} aria-pressed={tool === t} onClick={() => setTool(t)} title={TOOL_INFO[t].hint || undefined}>
            <span className="tool-icon" aria-hidden="true">{t === 'select' && movingPhoto ? '✥' : TOOL_INFO[t].icon}</span> {t === 'select' && movingPhoto ? 'Move photo' : TOOL_INFO[t].label}
          </button>
        ))}
      </div>
      <ViewSwitch editor={editor} />
      {tool !== 'select' && (
        <div className="map-float map-hint">
          {TOOL_INFO[tool].hint}
          {trace && <> · {trace.length} corner{trace.length > 1 ? 's' : ''}</>}
          {' · '}
          {trace && trace.length >= 3 && <><button className="link" onClick={pointer.finishTrace}>finish</button> · </>}
          {trace && <><button className="link" onClick={pointer.undoCorner}>undo corner</button> · </>}
          <button className="link" onClick={() => setTool('select')}>cancel</button>
        </div>
      )}
      {mapPick && <div className="map-float map-hint">{mapPick.hint || `${Click} the same spot on the map`} · <button className="link" onClick={() => editor.setMapPick(null)}>cancel</button></div>}
      <div className="map-float map-zoom">
        <button onClick={() => zoomBy(1.4)} aria-label="Zoom in">+</button>
        <button onClick={() => zoomBy(1 / 1.4)} aria-label="Zoom out">−</button>
        <button onClick={fit} title="Fit the yard in view" aria-label="Fit the yard in view">⤢</button>
      </div>
      <div className="map-float north" title={`North is ${site.northDeg}° clockwise from up`} role="img" aria-label="North arrow">
        <span style={{ transform: `rotate(${site.northDeg}deg)` }}>▲<b>N</b></span>
      </div>
      <div className={`map-float map-legend ${legendOpen ? '' : 'collapsed'}`}>
        <button className="legend-toggle small" onClick={() => setLegendOpen(!legendOpen)} aria-expanded={legendOpen}>{legendOpen ? 'Hide key' : 'Map key'}</button>
        <MapLegend editor={editor} photo={photoOn} computing={showSun && !sunMap} traced={!!site.boundary} scan={!!scan} />
        <label className="row gap small"><input type="checkbox" checked={photoOn} onChange={(e) => { setPhotoOn(e.target.checked); savePref('photo', e.target.checked); }} /> Aerial photo</label>
      </div>
      <div className="map-float scalebar" aria-hidden="true">
        <span style={{ width: scaleFt * view.s }} />
        {scaleFt} ft
      </div>
      {text && hover && <div className="map-readout" style={{ left: Math.min(hover.sx + 14, pane.w - 260), top: hover.sy + 16 }}>{text}</div>}
      {photoOn && <div className="attribution">{IMAGERY_ATTRIBUTION}</div>}
    </div>
  );
}
