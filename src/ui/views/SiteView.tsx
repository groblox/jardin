// Site & sun: a full-height map of the yard on an aerial photo, with a five-step side panel —
// Your yard → Trees & buildings → Heights → Sun → Beds. One step's controls at a time.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bed, Obstacle, Pt, SetupStepId, Site } from '../../core/types.ts';
import { useGarden } from '../store.tsx';
import { useElementSize, useMediaQuery, useThemeVersion } from '../hooks.ts';
import { chooseCellFt, instantShade, pointInPolygon, sunCategory, type SunPeriod } from '../../core/shade.ts';
import { findBestPlacements, sampleMap, type PlacementCandidate } from '../../core/placement.ts';
import { newBed } from '../../core/defaults.ts';
import { fmtDate, isoDate, uid } from '../../core/util.ts';
import { cssVar } from '../sunColors.ts';
import { Field, NumberInput, Status } from '../components/Field.tsx';
import { HelpTip } from '../components/Page.tsx';
import { BottomSheet } from '../components/Overlay.tsx';
import { SurveyPanel } from './SurveyPanel.tsx';
import { mapToLatLon, siteAnchor } from '../../core/geo.ts';
import { obstacleCentre, type DraftItem } from '../../core/survey.ts';
import { PhotoMeasure, type MapMarker } from './PhotoMeasure.tsx';
import { useImage } from '../image.ts';
import { useTiles } from '../imagery.ts';
import { chooseZoom, contourSegments, IMAGERY_ATTRIBUTION, tilesForView } from '../../core/tiles.ts';
import { clearSample, firstOpenStep, hasSampleData, isSampleBed, setupSteps, STEP_IDS } from '../../core/setup.ts';
import { api } from '../api.ts';
import { useFrostEstimate } from '../frost.ts';
import { distanceKm } from '../../core/weather.ts';
import { BedTurn, MeasurePanel, ObstacleEditor, PointInspector, sampleBedSun, UnderlayPanel } from './SitePanels.tsx';
import { clearBoundary, inLot, lotPolygon, moveObstacle, polygonArea, setBoundary } from '../../core/lot.ts';
import { Click, click, isNarrow, isTouch } from '../touch.ts';
import { LidarPanel } from './LidarPanel.tsx';
import { bedBounds, bedCentre, bedCorners, bedToMap, edgeAngles, inBed, normAngle, snapBedAngle } from '../../core/bedgeo.ts';
import { placeLabels, type LabelRequest } from '../../core/labels.ts';
import { DEG } from '../../core/util.ts';
import { SkyPhotosPanel } from './SkyPhotos.tsx';

/**
 * Sun-hours heatmap: one amber hue from dark (shade) to bright (full sun), saturating at 10 h.
 * Dark-to-light because it sits on a dark aerial photo, and shade-is-dark / sun-is-bright reads at a glance.
 */
const HEAT_MAX_H = 10;
const HEAT_STOPS: [number, number, number][] = [[43, 29, 10], [107, 67, 16], [176, 106, 18], [233, 162, 59], [255, 224, 138]];
function heatColor(hours: number): [number, number, number] {
  const f = (Math.max(0, Math.min(1, hours / HEAT_MAX_H))) * (HEAT_STOPS.length - 1);
  const i = Math.min(HEAT_STOPS.length - 2, Math.floor(f));
  const u = f - i;
  return [0, 1, 2].map((k) => Math.round(HEAT_STOPS[i][k] + (HEAT_STOPS[i + 1][k] - HEAT_STOPS[i][k]) * u)) as [number, number, number];
}
const HEAT_CSS = `linear-gradient(90deg, ${HEAT_STOPS.map((c, i) => `rgb(${c.join(',')}) ${(i / (HEAT_STOPS.length - 1)) * 100}%`).join(', ')})`;

/** Scan height colours: low = cyan, 30 ft = green, 60 ft = yellow, 100 ft+ = orange-red. */
const SCAN_STOPS: [number, [number, number, number]][] = [[0, [120, 220, 255]], [30, [80, 230, 120]], [60, [250, 220, 60]], [100, [255, 90, 60]]];
function scanColor(ft: number): [number, number, number] {
  for (let i = 1; i < SCAN_STOPS.length; i++) {
    const [h1, c1] = SCAN_STOPS[i];
    if (ft <= h1) {
      const [h0, c0] = SCAN_STOPS[i - 1];
      const u = (ft - h0) / (h1 - h0);
      return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * u)) as [number, number, number];
    }
  }
  return SCAN_STOPS[SCAN_STOPS.length - 1][1];
}

type Tool = 'select' | 'lot' | 'bed' | 'building' | 'tree' | 'fence' | 'measure';
/** A polygon whose corners can be dragged: the traced lot, or the selected building. */
type EditTarget = { kind: 'lot' } | { kind: 'building'; id: string };
type Sel = { type: 'bed' | 'obstacle'; id: string } | null;
/** Screen px = o + feet · s */
type View = { s: number; ox: number; oy: number };
type Gesture =
  | { kind: 'pan'; sx: number; sy: number; v: View; moved: boolean; x: number; y: number }
  | { kind: 'photo'; sx: number; sy: number; moved: boolean }
  | { kind: 'move'; sel: NonNullable<Sel>; lastX: number; lastY: number; sx: number; sy: number; started: boolean }
  // Dragging the selected bed's turn handle.
  | { kind: 'turn'; id: string }
  // pts: the live outline while dragging (insertAt: a "+" handle that becomes a corner once the drag starts)
  | { kind: 'vertex'; target: EditTarget; i: number; moved: boolean; sx: number; sy: number; pts: Pt[]; insertAt?: number }
  // A press that becomes a corner/tree on release, or a box (building) / pan if the finger drags.
  | { kind: 'press'; mode: 'box' | 'corner' | 'tree'; sx: number; sy: number; x: number; y: number }
  // Two fingers: pinch to zoom and drag to pan. 'dead' swallows the rest of a gesture after a pinch.
  | { kind: 'pinch'; v: View; d0: number; cx: number; cy: number }
  | { kind: 'dead' };

const STEP_LABEL: Record<SetupStepId, string> = { yard: 'Your yard', trees: 'Trees', heights: 'Heights', sun: 'Sun', beds: 'Beds' };
const STEP_TOOLS: Record<SetupStepId, Tool[]> = {
  yard: ['select', 'lot', 'measure'],
  trees: ['select', 'building', 'tree', 'fence', 'measure'],
  heights: ['select', 'measure'],
  sun: ['select', 'measure'],
  beds: ['select', 'bed', 'measure'],
};
const TOOL_INFO: Record<Tool, { label: string; icon: string; hint: string }> = {
  select: { label: 'Select', icon: '↖', hint: '' },
  lot: { label: 'Trace lot', icon: '⬠', hint: `${Click} each corner of your property · ${click} the first corner to finish` },
  bed: { label: 'Draw bed', icon: '▦', hint: `Drag on the map to draw a bed (or ${click} for a 4×8)` },
  building: { label: 'Building', icon: '⌂', hint: `${Click} each corner of the roof · ${click} the first corner to finish${isTouch ? '' : ' (or drag a box)'}` },
  tree: { label: 'Tree', icon: '●', hint: `${Click} the middle of a tree` },
  fence: { label: 'Fence / hedge', icon: '┃', hint: 'Drag along a fence, wall or hedge' },
  measure: { label: 'Measure', icon: '↔', hint: 'Drag to measure a distance' },
};
const PERIODS: { id: SunPeriod; label: string }[] = [
  { id: 'season', label: 'Growing season (frost-free)' },
  { id: 'summer-solstice', label: 'Midsummer (Jun 21)' },
  { id: 'equinox', label: 'Spring / fall equinox' },
  { id: 'winter-solstice', label: 'Midwinter (Dec 21)' },
  { id: 'year', label: 'Whole year' },
  { id: 'date', label: 'A specific date' },
];

// Map ink tuned to read on aerial photos (light strokes with a dark halo).
const INK = {
  halo: 'rgba(0, 0, 0, 0.6)',
  lot: '#ffffff',
  building: '#ffffff',
  buildingFill: 'rgba(255, 255, 255, 0.2)',
  tree: '#c5f2a8',
  treeFillD: 'rgba(140, 220, 100, 0.07)',
  treeFillE: 'rgba(40, 170, 120, 0.16)',
  fence: '#ffc46b',
  check: '#ffc233',
  sel: '#5ee1ff',
  bed: '#f6d7ae',
  bedFill: 'rgba(110, 66, 34, 0.62)',
  draft: '#5aaeff',
  candidate: '#5aaeff',
  sun6: '#ffd23f',
  shade: [8, 14, 34] as const,
};

function segDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
}


/** Feet that obstacles reach beyond the lot (for framing the view), capped. */
function surroundFt(site: Site, extra: Obstacle[], cap = 150) {
  let m = 0;
  for (const o of [...site.obstacles, ...extra]) {
    const pts = o.kind === 'building' ? o.points : o.kind === 'tree' ? [[o.x - o.canopyRadiusFt, o.y - o.canopyRadiusFt], [o.x + o.canopyRadiusFt, o.y + o.canopyRadiusFt]] : [[o.x1, o.y1], [o.x2, o.y2]];
    for (const [x, y] of pts) m = Math.max(m, -x, -y, x - site.widthFt, y - site.depthFt);
  }
  return Math.min(cap, m);
}

function localOffsetSec(w: { utcOffsetSeconds: number } | null) {
  return w ? w.utcOffsetSeconds : -new Date().getTimezoneOffset() * 60;
}

function niceScale(pxPerFt: number) {
  for (const L of [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]) if (L * pxPerFt >= 60) return L;
  return 1000;
}

const load = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v == null ? d : (JSON.parse(v) as T);
  } catch {
    return d;
  }
};
const save = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* private mode */
  }
};

export function SiteView() {
  const { garden, update, removeWithUndo, sun, weather, setSelectedBedId, setTab, lidar, pendingSiteStep, clearPendingSiteStep } = useGarden();
  const [scanOverlay, setScanOverlay] = useState(false);
  const [sunStyle, setSunStyleState] = useState<'heat' | 'shade'>(() => load('jardin.sunStyle', 'heat'));
  const setSunStyle = (s: 'heat' | 'shade') => {
    setSunStyleState(s);
    save('jardin.sunStyle', s);
  };
  // The scan's heights as a picture in map feet (one pixel per height-field cell).
  const scanImg = useMemo(() => {
    const hf = lidar.hf;
    if (!hf) return null;
    const off = document.createElement('canvas');
    off.width = hf.cols;
    off.height = hf.rows;
    const octx = off.getContext('2d')!;
    const img = octx.createImageData(hf.cols, hf.rows);
    for (let i = 0; i < hf.cols * hf.rows; i++) {
      const t = hf.top[i];
      if (t < 3) continue;
      const [r, g, b] = hf.solid[i] ? [255, 255, 255] : scanColor(t);
      img.data.set([r, g, b, hf.solid[i] ? 150 : 185], i * 4);
    }
    octx.putImageData(img, 0, 0);
    return off;
  }, [lidar.hf]);
  const site = garden.site;
  const steps = setupSteps(garden);
  // Once every step is ticked this is a place to look at sun and beds, not a wizard: plain tabs, no
  // Back / Next, and it opens on Sun or Beds. (A step's tick can come undone — say the last bed is
  // deleted — and then the wizard comes back, leading to what is left to do.)
  const allDone = steps.every((x) => x.done);
  const [step, setStepState] = useState<SetupStepId>(() => {
    const s = load<string>('jardin.siteStep', '');
    const saved = (STEP_IDS as string[]).includes(s) ? (s as SetupStepId) : null;
    if (allDone) return saved === 'beds' ? 'beds' : 'sun';
    return saved ?? firstOpenStep(steps);
  });
  const [tool, setTool] = useState<Tool>('select');
  const [sel, setSel] = useState<Sel>(null);
  const [inspect, setInspect] = useState<{ x: number; y: number } | null>(null);
  const [photoOn, setPhotoOnState] = useState(() => load('jardin.photo', true));
  const setPhotoOn = (v: boolean) => { setPhotoOnState(v); save('jardin.photo', v); };
  const [sunMode, setSunMode] = useState<'avg' | 'shadow'>('avg');
  const today = isoDate(new Date());
  const [shadowDate, setShadowDate] = useState(today);
  const [shadowMin, setShadowMin] = useState(13 * 60);
  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [measure, setMeasure] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [placeOpts, setPlaceOpts] = useState({ widthFt: 4, lengthFt: 8, targetHours: 6, count: 5 });
  const [candidates, setCandidates] = useState<PlacementCandidate[]>([]);
  const [ghosts, setGhosts] = useState<DraftItem[] | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [mapPick, setMapPickState] = useState<((x: number, y: number) => void) | null>(null);
  const [mapPickHint, setMapPickHint] = useState('');
  const setMapPick = (fn: ((x: number, y: number) => void) | null, hint?: string) => {
    setMapPickState(() => fn);
    setMapPickHint(hint ?? '');
  };
  const [markers, setMarkers] = useState<MapMarker[] | null>(null);
  const [hover, setHover] = useState<{ sx: number; sy: number; x: number; y: number } | null>(null);
  const [photoDrag, setPhotoDrag] = useState<{ dx: number; dy: number } | null>(null);
  const [userView, setUserView] = useState<View | null>(null);
  // Corners clicked so far while tracing the lot or a building.
  const [trace, setTrace] = useState<Pt[] | null>(null);
  /** The selected bed's turn handle is being dragged. */
  const [turning, setTurning] = useState(false);
  const underlayImg = useImage(site.underlay?.dataUrl);
  const [paneRef, pane] = useElementSize<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  // Fingers currently down, and how much bigger hit targets should be for the last pointer used.
  const pointers = useRef(new Map<number, { sx: number; sy: number }>());
  const hitK = useRef(isTouch ? 2.2 : 1);
  const lastTap = useRef<{ t: number; sx: number; sy: number } | null>(null);
  const [legendOpen, setLegendOpen] = useState(() => !isNarrow());
  const themeV = useThemeVersion();
  const [height, setHeight] = useState(640);

  // Fill the window below the top bar.
  useEffect(() => {
    const fit = () => {
      const top = rootRef.current?.getBoundingClientRect().top ?? 80;
      setHeight(Math.max(420, window.innerHeight - top - 16));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const goStep = (s: SetupStepId) => {
    setStepState(s);
    save('jardin.siteStep', s);
    setTool('select');
    setSel(null);
    setInspect(null);
    setCandidates([]);
    setPhotoOpen(false);
    setMeasure(null);
    setUserView(null);
    setTrace(null);
  };
  const confirmStep = (id: SetupStepId) =>
    update((g) => ({ ...g, setup: { ...g.setup, confirmed: [...new Set([...(g.setup?.confirmed ?? []).filter((x) => STEP_IDS.includes(x)), id])] } }));
  // Another page asked for a particular step (openSiteStep): go there, once.
  useEffect(() => {
    if (!pendingSiteStep) return;
    if (pendingSiteStep !== step) goStep(pendingSiteStep);
    clearPendingSiteStep();
  }, [pendingSiteStep]); // eslint-disable-line react-hooks/exhaustive-deps
  const stepIdx = STEP_IDS.indexOf(step);
  const next = () => {
    confirmStep(step);
    if (stepIdx < STEP_IDS.length - 1) goStep(STEP_IDS[stepIdx + 1]);
    else {
      const bed = garden.beds.find((b) => !isSampleBed(b.id)) ?? garden.beds[0];
      if (bed) setSelectedBedId(bed.id);
      setTab('beds');
    }
  };

  // ---------- view ----------
  const showSun = step === 'sun' || step === 'beds';
  const sunGrid = step === 'beds' ? sun.season : sun.map;
  const surround = useMemo(() => surroundFt(site, (ghosts ?? []).map((g) => g.obstacle)), [site, ghosts]);
  const fitView = useMemo<View>(() => {
    const m = step === 'yard' ? 60 : showSun ? 14 : Math.max(12, Math.min(surround, 90) + 8);
    const w = Math.max(100, pane.w);
    const h = Math.max(100, pane.h);
    const padTop = 56;
    const padBot = 44;
    const s = Math.min((w - 24) / (site.widthFt + 2 * m), (h - padTop - padBot) / (site.depthFt + 2 * m));
    return { s, ox: w / 2 - (site.widthFt / 2) * s, oy: padTop + (h - padTop - padBot) / 2 - (site.depthFt / 2) * s };
  }, [pane.w, pane.h, site.widthFt, site.depthFt, surround, step, showSun]);
  const view = userView ?? fitView;
  const zoomAt = (factor: number, cx = pane.w / 2, cy = pane.h / 2) =>
    setUserView((v0) => {
      const v = v0 ?? fitView;
      const s = Math.max(0.4, Math.min(80, v.s * factor));
      const k = s / v.s;
      return { s, ox: cx - (cx - v.ox) * k, oy: cy - (cy - v.oy) * k };
    });

  // Wheel zoom needs a non-passive listener.
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  });

  // ---------- aerial photo ----------
  const anchor = siteAnchor(site);
  const imgSite = useMemo<Site>(() => (photoDrag ? { ...site, geo: { ...anchor, x: anchor.x + photoDrag.dx, y: anchor.y + photoDrag.dy } } : site), [site, photoDrag]);
  const dpr = window.devicePixelRatio || 1;
  const vx0 = -view.ox / view.s;
  const vy0 = -view.oy / view.s;
  const vx1 = (pane.w - view.ox) / view.s;
  const vy1 = (pane.h - view.oy) / view.s;
  const tiles = useMemo(() => {
    if (!photoOn || !pane.w) return [];
    const z = chooseZoom(site.lat, view.s * dpr);
    return [...tilesForView(imgSite, vx0, vy0, vx1, vy1, Math.max(3, z - 2)), ...tilesForView(imgSite, vx0, vy0, vx1, vy1, z)];
  }, [photoOn, imgSite, vx0, vy0, vx1, vy1, view.s, dpr, pane.w]);
  const { get: tileImg, version: tilesV } = useTiles(tiles.map((t) => t.url));

  const shadowInstant = useMemo(() => {
    const [y, m, d] = shadowDate.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d) + shadowMin * 60000 - localOffsetSec(weather) * 1000);
  }, [shadowDate, shadowMin, weather]);
  const shade = useMemo(() => (step === 'sun' && sunMode === 'shadow' ? instantShade(site, shadowInstant, chooseCellFt(site, 6000)) : null), [step, sunMode, site, shadowInstant]);
  const contours = useMemo(() => {
    if (!showSun || sunMode === 'shadow' || !sunGrid) return null;
    const g = sunGrid;
    return {
      six: contourSegments(g.sunHours, g.cols, g.rows, g.cellFt, 6, g.blocked),
      four: contourSegments(g.sunHours, g.cols, g.rows, g.cellFt, 4, g.blocked),
    };
  }, [showSun, sunMode, sunGrid]);

  // ---------- polygon editing ----------
  const editTarget: EditTarget | null =
    tool !== 'select' || trace
      ? null
      : step === 'yard'
        ? site.boundary ? { kind: 'lot' } : null
        : (step === 'trees' || step === 'heights') && sel?.type === 'obstacle' && site.obstacles.some((o) => o.id === sel.id && o.kind === 'building')
          ? { kind: 'building', id: sel.id }
          : null;
  const editPts: Pt[] | null = !editTarget
    ? null
    : editTarget.kind === 'lot'
      ? site.boundary ?? null
      : ((o) => (o?.kind === 'building' ? o.points : null))(site.obstacles.find((o) => o.id === editTarget.id));
  const rubber = trace ? hover : null;
  // Beds can be turned where they can be moved: the Beds step, with nothing being drawn.
  const turnBed = step === 'beds' && tool === 'select' && !mapPick && sel?.type === 'bed' ? garden.beds.find((b) => b.id === sel.id) : undefined;
  const turnHandle = turnBed
    ? (() => {
        const t = (turnBed.rotDeg ?? 0) * DEG;
        const base = bedToMap(turnBed, turnBed.widthFt / 2, 0);
        const len = 28 / view.s;
        return { bed: turnBed, base, knob: [base[0] + Math.sin(t) * len, base[1] - Math.cos(t) * len] as Pt };
      })()
    : null;

  // ---------- drawing ----------
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !pane.w) return;
    cv.width = Math.round(pane.w * dpr);
    cv.height = Math.round(pane.h * dpr);
    const ctx = cv.getContext('2d')!;
    const { s, ox, oy } = view;
    const px = 1 / s;
    const W = site.widthFt;
    const D = site.depthFt;
    const photo = photoOn;
    const lot = lotPolygon(site);
    const polyPath = (pts: Pt[], close = true) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (close) ctx.closePath();
    };
    const clipToLot = () => {
      if (!site.boundary) return;
      polyPath(lot);
      ctx.clip();
    };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = photo ? '#262a25' : cssVar('--surface-2');
    ctx.fillRect(0, 0, pane.w, pane.h);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);

    if (photo) {
      ctx.imageSmoothingEnabled = true;
      for (const t of tiles) {
        const im = tileImg(t.url);
        if (!im) continue;
        ctx.save();
        ctx.transform(...t.m);
        ctx.drawImage(im, 0, 0, 256.6, 256.6);
        ctx.restore();
      }
    } else {
      ctx.fillStyle = cssVar('--map-ground');
      ctx.fillRect(0, 0, W, D);
      ctx.strokeStyle = cssVar('--map-grid');
      ctx.lineWidth = px;
      ctx.beginPath();
      for (let x = 10; x < W; x += 10) { ctx.moveTo(x, 0); ctx.lineTo(x, D); }
      for (let y = 10; y < D; y += 10) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    }
    const u = site.underlay;
    if (scanImg && scanOverlay && step === 'trees' && lidar.hf) {
      const hf = lidar.hf;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(scanImg, hf.x0, hf.y0, hf.cols * hf.cell, hf.rows * hf.cell);
    }
    if (u && underlayImg) {
      const uh = (u.widthFt * underlayImg.naturalHeight) / underlayImg.naturalWidth;
      ctx.save();
      ctx.globalAlpha = u.opacity;
      // Turned about its centre, so the scale/offset fields keep meaning the same thing.
      ctx.translate(u.x + u.widthFt / 2, u.y + uh / 2);
      if (u.rotDeg) ctx.rotate((u.rotDeg * Math.PI) / 180);
      ctx.drawImage(underlayImg, -u.widthFt / 2, -uh / 2, u.widthFt, uh);
      ctx.restore();
    }

    // Sun: shade darkens the ground in proportion to missing hours (8 h+ = untouched).
    const paintGrid = (cols: number, rows: number, cell: number, color: (i: number) => number) => {
      const off = document.createElement('canvas');
      off.width = cols;
      off.height = rows;
      const octx = off.getContext('2d')!;
      const img = octx.createImageData(cols, rows);
      const [r, g, b] = INK.shade;
      for (let i = 0; i < cols * rows; i++) img.data.set([r, g, b, Math.round(color(i) * 255)], i * 4);
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(off, 0, 0, cols * cell, rows * cell);
    };
    const paintHeat = (cols: number, rows: number, cell: number, hours: Float32Array, blocked: Uint8Array) => {
      const off = document.createElement('canvas');
      off.width = cols;
      off.height = rows;
      const octx = off.getContext('2d')!;
      const img = octx.createImageData(cols, rows);
      for (let i = 0; i < cols * rows; i++) if (!blocked[i]) img.data.set([...heatColor(hours[i]), 200], i * 4);
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(off, 0, 0, cols * cell, rows * cell);
    };
    ctx.save();
    clipToLot();
    if (showSun && sunMode === 'avg' && sunGrid && sunStyle === 'heat') {
      paintHeat(sunGrid.cols, sunGrid.rows, sunGrid.cellFt, sunGrid.sunHours, sunGrid.blocked);
    } else if (showSun && sunMode === 'avg' && sunGrid) {
      const g = sunGrid;
      paintGrid(g.cols, g.rows, g.cellFt, (i) => (g.blocked[i] ? 0 : Math.pow(1 - Math.min(1, g.sunHours[i] / 8), 0.7) * 0.82));
    } else if (shade) {
      const cell = chooseCellFt(site, 6000);
      paintGrid(shade.cols, shade.rows, cell, (i) => (shade.sample.el <= 0 ? 0.6 : (1 - shade.trans[i]) * 0.62));
    }
    ctx.restore();

    // Dim everything outside the lot so the yard stands out.
    ctx.fillStyle = photo ? `rgba(0, 0, 0, ${step === 'yard' ? 0.3 : 0.45})` : cssVar('--surface-2');
    ctx.beginPath();
    ctx.rect(vx0 - 5, vy0 - 5, vx1 - vx0 + 10, vy1 - vy0 + 10);
    lot.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill('evenodd');

    const haloStroke = (color: string, w: number, dash: number[] = []) => {
      ctx.setLineDash(dash.map((d) => d * px));
      ctx.lineJoin = 'round';
      ctx.lineWidth = (w + 2.5) * px;
      ctx.strokeStyle = photo ? INK.halo : 'rgba(255,255,255,0.7)';
      ctx.stroke();
      ctx.lineWidth = w * px;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const label = (text: string, x: number, y: number, opts: { size?: number; weight?: number; color?: string } = {}) => {
      ctx.font = `${opts.weight ?? 600} ${(opts.size ?? 12) * px}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.5 * px;
      ctx.strokeStyle = photo ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.9)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = opts.color ?? (photo ? '#ffffff' : cssVar('--text-primary'));
      ctx.fillText(text, x, y);
    };
    const ink = (c: string, themed: string) => (photo ? c : cssVar(themed));
    // Names of beds, trees and buildings are collected while the shapes are drawn, then laid out together
    // (core/labels.ts) so they don't sit on top of each other or run off the edge of the map.
    type MapLabel = { text: string; opts: { size?: number; weight?: number; color?: string } };
    const mapLabels: LabelRequest<MapLabel>[] = [];
    const queueLabel = (text: string, spots: [number, number][], priority: number, required: boolean, opts: MapLabel['opts'] = {}) => {
      ctx.font = `${opts.weight ?? 600} ${(opts.size ?? 12) * px}px system-ui, sans-serif`;
      mapLabels.push({ item: { text, opts }, w: ctx.measureText(text).width + 4 * px, h: (opts.size ?? 12) * 1.35 * px, spots, priority, required });
    };

    // 6 h / 4 h sun lines
    ctx.save();
    clipToLot();
    if (contours) {
      for (const [segs, dash, w] of [[contours.four, [5, 4], 1.4], [contours.six, [], 2]] as const) {
        ctx.beginPath();
        for (const [a, b, c, d] of segs) { ctx.moveTo(a, b); ctx.lineTo(c, d); }
        haloStroke(sunStyle === 'heat' ? '#ffffff' : INK.sun6, w, [...dash]);
      }
    }

    ctx.restore();
    // Lot line
    polyPath(lot);
    haloStroke(ink(INK.lot, '--text-muted'), step === 'yard' ? 3 : 1.8, step === 'yard' ? [] : [8, 5]);
    if (step === 'yard' && !trace) label(site.boundary ? `Your lot · ${Math.round(polygonArea(lot)).toLocaleString()} sq ft` : `Your lot · ${W} × ${D} ft`, W / 2, Math.min(...lot.map((q) => q[1])) - 12 * px, { size: 13 });

    // Obstacles
    const showLabels = s > 2.2;
    const faded = step === 'yard';
    for (const o of site.obstacles) {
      const isSel = (sel?.type === 'obstacle' && sel.id === o.id) || focusId === o.id;
      const [cx, cy] = obstacleCentre(o);
      const offLot = !inLot(site, cx, cy);
      ctx.globalAlpha = faded ? 0.45 : 1;
      const check = !!o.review && (step === 'trees' || step === 'heights');
      const dash = o.review && o.kind !== 'fence' ? [6, 4] : [];
      if (o.kind === 'building') {
        ctx.beginPath();
        o.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = photo ? INK.buildingFill : cssVar('--building');
        ctx.fill();
        haloStroke(isSel ? INK.sel : ink(INK.building, '--obstacle-line'), isSel ? 3 : 1.8, dash);
      } else if (o.kind === 'tree') {
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.canopyRadiusFt, 0, Math.PI * 2);
        ctx.fillStyle = photo ? (o.deciduous ? INK.treeFillD : INK.treeFillE) : cssVar(o.deciduous ? '--tree-deciduous' : '--tree-evergreen');
        ctx.fill();
        haloStroke(isSel ? INK.sel : ink(INK.tree, '--obstacle-line'), isSel ? 3 : 1.6, dash);
        ctx.beginPath();
        ctx.arc(o.x, o.y, Math.max(0.7, 2.2 * px), 0, Math.PI * 2);
        ctx.fillStyle = photo ? '#ffffff' : cssVar('--trunk');
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(o.x1, o.y1);
        ctx.lineTo(o.x2, o.y2);
        haloStroke(isSel ? INK.sel : ink(INK.fence, '--fence'), isSel ? 4.5 : 3, o.transmittance > 0 ? [4, 3] : []);
      }
      if (!faded && (showLabels || isSel)) {
        const text = offLot && !isSel ? `${o.heightFt} ft` : `${o.name} · ${o.heightFt} ft`;
        // Below the tree (else above it, else on it); in the middle of a building; just off a fence.
        const spots: [number, number][] = o.kind === 'tree'
          ? [[o.x, o.y + o.canopyRadiusFt + 9 * px], [o.x, o.y - o.canopyRadiusFt - 9 * px], [o.x, o.y]]
          : o.kind === 'building' ? [[cx, cy], [cx, cy - 14 * px], [cx, cy + 14 * px]]
            : [[(o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2 - 9 * px], [(o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2 + 9 * px]];
        // The selection always shows; the rest give way to bed names, off-lot ones first.
        queueLabel(check ? `${text} ?` : text, spots, isSel ? 3 : offLot ? 0 : 1, isSel, { size: offLot ? 10.5 : 12, color: check ? INK.check : undefined, weight: offLot ? 500 : 600 });
      }
    }
    ctx.globalAlpha = 1;

    // Beds
    for (const b of garden.beds) {
      const isSel = sel?.type === 'bed' && sel.id === b.id;
      ctx.globalAlpha = faded ? 0.45 : 1;
      polyPath(bedCorners(b));
      ctx.fillStyle = photo ? INK.bedFill : cssVar('--bed-fill');
      ctx.fill();
      haloStroke(isSel ? INK.sel : ink(INK.bed, '--bed-line'), isSel ? 3 : 2);
      if (!faded && !(isSel && turnHandle)) {
        const bb = bedBounds(b);
        const mx = (bb.x0 + bb.x1) / 2;
        // Above the bed, else below it, else on it: beds side by side would otherwise print their names over each other.
        queueLabel(b.name, [[mx, bb.y0 - 9 * px], [mx, bb.y1 + 9 * px], [mx, (bb.y0 + bb.y1) / 2]], isSel ? 3 : 2, true, { size: 12 });
      }
    }
    ctx.globalAlpha = 1;
    // A few pixels of margin keeps names off the very edge of the map.
    for (const l of placeLabels(mapLabels, { x0: vx0, y0: vy0, x1: vx1, y1: vy1 }, 3 * px)) label(l.item.text, l.x, l.y, l.item.opts);
    // The selected bed's turn handle sticks out of the side that's the top of its Beds grid.
    if (turnHandle) {
      const { base, knob, bed: tb } = turnHandle;
      ctx.beginPath();
      ctx.moveTo(base[0], base[1]);
      ctx.lineTo(knob[0], knob[1]);
      haloStroke(INK.sel, 2);
      ctx.beginPath();
      ctx.arc(knob[0], knob[1], 7 * px, 0, Math.PI * 2);
      ctx.fillStyle = turning ? INK.sel : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2 * px;
      ctx.strokeStyle = photo ? '#000000' : INK.sel;
      ctx.stroke();
      // ⟳ glyph in the knob
      ctx.beginPath();
      ctx.arc(knob[0], knob[1], 3.6 * px, -Math.PI * 0.9, Math.PI * 0.55);
      ctx.lineWidth = 1.4 * px;
      ctx.strokeStyle = '#000000';
      ctx.stroke();
      // Name (and angle) just beyond the knob, clear of it whichever way the handle points.
      const rot = tb.rotDeg ?? 0;
      const text = turning || rot ? `${tb.name} · ${Number.isInteger(rot) ? rot : rot.toFixed(1)}°` : tb.name;
      const weight = turning ? 700 : 600;
      ctx.font = `${weight} ${12 * px}px system-ui, sans-serif`;
      const halfW = ctx.measureText(text).width / 2;
      const dx = (knob[0] - base[0]) / (Math.hypot(knob[0] - base[0], knob[1] - base[1]) || 1);
      const dy = (knob[1] - base[1]) / (Math.hypot(knob[0] - base[0], knob[1] - base[1]) || 1);
      const off = 11 * px + Math.abs(dx) * halfW + Math.abs(dy) * 7 * px;
      label(text, knob[0] + dx * off, knob[1] + dy * off, { size: 12, weight });
    }

    candidates.forEach((c, i) => {
      ctx.beginPath();
      ctx.rect(c.x, c.y, c.widthFt, c.lengthFt);
      haloStroke(INK.candidate, 2.2, [5, 4]);
      ctx.beginPath();
      ctx.arc(c.x + c.widthFt / 2, c.y + c.lengthFt / 2, 10 * px, 0, Math.PI * 2);
      ctx.fillStyle = '#1f6fd1';
      ctx.fill();
      label(String(i + 1), c.x + c.widthFt / 2, c.y + c.lengthFt / 2, { size: 12, weight: 700 });
    });

    if (ghosts) {
      for (const g of ghosts) {
        const o = g.obstacle;
        const focus = focusId === o.id;
        ctx.globalAlpha = g.selected ? 1 : 0.4;
        ctx.beginPath();
        if (o.kind === 'building') { o.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
        else if (o.kind === 'tree') ctx.arc(o.x, o.y, o.canopyRadiusFt, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(90, 174, 255, 0.16)';
        ctx.fill();
        haloStroke(INK.draft, focus ? 3.5 : 2, g.selected ? [6, 3] : [2, 3]);
        if ((focus || g.selected) && (showLabels || focus)) {
          const [lx, ly] = o.kind === 'tree' ? [o.x, o.y] : obstacleCentre(o);
          label(`${o.heightFt} ft`, lx, ly, { size: focus ? 13 : 11 });
        }
      }
      ctx.globalAlpha = 1;
    }

    if (markers) {
      for (const m of markers) {
        ctx.beginPath();
        ctx.arc(m.x, m.y, 8 * px, 0, Math.PI * 2);
        ctx.fillStyle = m.active ? '#22b14c' : '#1f6fd1';
        ctx.fill();
        ctx.lineWidth = 1.5 * px;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        label(m.label, m.x, m.y, { size: 10, weight: 700 });
      }
    }

    if (draft) {
      ctx.beginPath();
      if (tool === 'fence' || tool === 'measure') { ctx.moveTo(draft.x0, draft.y0); ctx.lineTo(draft.x1, draft.y1); }
      else ctx.rect(Math.min(draft.x0, draft.x1), Math.min(draft.y0, draft.y1), Math.abs(draft.x1 - draft.x0), Math.abs(draft.y1 - draft.y0));
      haloStroke(INK.sel, 2, [4, 3]);
    }
    const ml = draft && tool === 'measure' ? draft : measure;
    if (ml) {
      ctx.beginPath();
      ctx.moveTo(ml.x0, ml.y0);
      ctx.lineTo(ml.x1, ml.y1);
      haloStroke(INK.sel, 2.5);
      label(`${Math.hypot(ml.x1 - ml.x0, ml.y1 - ml.y0).toFixed(1)} ft`, (ml.x0 + ml.x1) / 2, (ml.y0 + ml.y1) / 2 - 12 * px, { size: 13, weight: 700 });
    }
    if (inspect) {
      ctx.beginPath();
      ctx.arc(inspect.x, inspect.y, 7 * px, 0, Math.PI * 2);
      ctx.fillStyle = INK.sun6;
      ctx.fill();
      ctx.lineWidth = 2 * px;
      ctx.strokeStyle = '#000000';
      ctx.stroke();
    }
    if (shade && shade.sample.el > 0) {
      // Where the sun is, for the shadows view.
      const len = Math.min(W, D) * 0.5 + 10;
      const sx = W / 2 + shade.sample.dx * len;
      const sy = D / 2 + shade.sample.dy * len;
      ctx.beginPath();
      ctx.arc(sx, sy, 11 * px, 0, Math.PI * 2);
      ctx.fillStyle = INK.sun6;
      ctx.fill();
      ctx.lineWidth = 2 * px;
      ctx.strokeStyle = '#000000';
      ctx.stroke();
    }

    // Polygon being traced: corners so far + a rubber band to the pointer.
    if (trace && trace.length) {
      const pts = rubber ? [...trace, [rubber.x, rubber.y] as Pt] : trace;
      polyPath(pts, false);
      haloStroke(INK.sel, 2.2);
      if (trace.length >= 2) {
        polyPath(pts);
        ctx.fillStyle = 'rgba(94, 225, 255, 0.12)';
        ctx.fill();
      }
      trace.forEach(([x, y], i) => {
        ctx.beginPath();
        ctx.arc(x, y, (i === 0 && trace.length >= 3 ? 7 : 4.5) * px, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 && trace.length >= 3 ? INK.sun6 : '#ffffff';
        ctx.fill();
        ctx.lineWidth = 1.5 * px;
        ctx.strokeStyle = '#000000';
        ctx.stroke();
      });
    }
    // Corner handles (drag to move) and edge midpoints (drag to add a corner).
    if (editPts) {
      editPts.forEach(([x, y], i) => {
        const [nx, ny] = editPts[(i + 1) % editPts.length];
        ctx.beginPath();
        ctx.arc((x + nx) / 2, (y + ny) / 2, 4.5 * px, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fill();
        ctx.lineWidth = 1.2 * px;
        ctx.strokeStyle = '#000000';
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo((x + nx) / 2 - 2.5 * px, (y + ny) / 2);
        ctx.lineTo((x + nx) / 2 + 2.5 * px, (y + ny) / 2);
        ctx.moveTo((x + nx) / 2, (y + ny) / 2 - 2.5 * px);
        ctx.lineTo((x + nx) / 2, (y + ny) / 2 + 2.5 * px);
        ctx.stroke();
      });
      for (const [x, y] of editPts) {
        ctx.beginPath();
        ctx.rect(x - 5 * px, y - 5 * px, 10 * px, 10 * px);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 1.5 * px;
        ctx.strokeStyle = '#000000';
        ctx.stroke();
      }
    }
  }, [pane.w, pane.h, view, dpr, tiles, tilesV, photoOn, site, garden.beds, sunGrid, showSun, sunMode, shade, contours, sel, candidates, draft, inspect, tool, themeV, underlayImg, measure, ghosts, focusId, markers, step, vx0, vy0, vx1, vy1, trace, rubber, editPts, scanImg, scanOverlay, lidar.hf, sunStyle, turnHandle?.knob[0], turnHandle?.knob[1], turning]);

  // ---------- interaction ----------
  const toFt = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    return { sx, sy, x: (sx - view.ox) / view.s, y: (sy - view.oy) / view.s };
  };

  const hitTest = (x: number, y: number): Sel => {
    const tol = (6 * hitK.current) / view.s;
    for (const b of [...garden.beds].reverse()) if (inBed(b, x, y)) return { type: 'bed', id: b.id };
    const obs = [...site.obstacles].reverse();
    for (const o of obs) if (o.kind === 'fence' && segDist(x, y, o.x1, o.y1, o.x2, o.y2) < Math.max(1.5, tol)) return { type: 'obstacle', id: o.id };
    for (const o of obs) if (o.kind === 'tree' && Math.hypot(x - o.x, y - o.y) <= o.canopyRadiusFt) return { type: 'obstacle', id: o.id };
    for (const o of obs) if (o.kind === 'building' && pointInPolygon(x, y, o.points)) return { type: 'obstacle', id: o.id };
    return null;
  };

  const updateObstacle = (id: string, fn: (o: Obstacle) => Obstacle) =>
    update((g) => ({ ...g, site: { ...g.site, obstacles: g.site.obstacles.map((o) => (o.id === id ? fn(o) : o)) } }));
  const updateBed = (id: string, fn: (b: Bed) => Bed) => update((g) => ({ ...g, beds: g.beds.map((b) => (b.id === id ? fn(b) : b)) }));
  /** Directions a turning bed's sides snap to: the lot lines, walls and fences near it, and other turned beds. */
  const turnRefs = () => {
    const b = turnHandle?.bed;
    if (!b) return [];
    const [cx, cy] = bedCentre(b);
    const reach = 40 + Math.hypot(b.widthFt, b.lengthFt) / 2;
    return [
      ...edgeAngles(lotPolygon(site)),
      ...site.obstacles.flatMap((o) =>
        o.kind === 'building' && o.points.some(([x, y]) => Math.hypot(x - cx, y - cy) < reach) ? edgeAngles(o.points)
          : o.kind === 'fence' && segDist(cx, cy, o.x1, o.y1, o.x2, o.y2) < reach ? edgeAngles([[o.x1, o.y1], [o.x2, o.y2]], false)
            : []),
      ...garden.beds.filter((o) => o.id !== b.id && o.rotDeg).map((o) => o.rotDeg!),
    ];
  };
  // What can be dragged around in each step (elsewhere a drag pans the map).
  const movable = (h: NonNullable<Sel>) => (h.type === 'bed' ? step === 'beds' : step === 'trees');

  const scr = (q: Pt) => [view.ox + q[0] * view.s, view.oy + q[1] * view.s] as const;
  const near = (q: Pt, sx: number, sy: number, r: number) => {
    const [a, b] = scr(q);
    return Math.hypot(a - sx, b - sy) <= r;
  };
  /** Snap to an existing corner (lot, buildings, the trace so far) within ~9 px. */
  const snapPt = (x: number, y: number, skip?: Pt): Pt => {
    let best: Pt = [x, y];
    let bd = (9 * Math.min(hitK.current, 1.6)) / view.s;
    const cands: Pt[] = [...lotPolygon(site), ...site.obstacles.flatMap((o) => (o.kind === 'building' ? o.points : [])), ...(trace ?? [])];
    for (const c of cands) {
      if (c === skip) continue;
      const d = Math.hypot(c[0] - x, c[1] - y);
      if (d < bd) {
        bd = d;
        best = [c[0], c[1]];
      }
    }
    return [Math.round(best[0] * 10) / 10, Math.round(best[1] * 10) / 10];
  };
  const handleAt = (sx: number, sy: number): { i: number; mid: boolean } | null => {
    if (!editPts) return null;
    // Nearest handle within reach (finger-sized on touch screens); corners win over "+" midpoints.
    const k = hitK.current;
    const dist = (q: Pt) => {
      const [a, b] = scr(q);
      return Math.hypot(a - sx, b - sy);
    };
    let bi = -1;
    let bd = 8 * k;
    for (let i = 0; i < editPts.length; i++) if (dist(editPts[i]) <= bd) { bd = dist(editPts[i]); bi = i; }
    if (bi >= 0) return { i: bi, mid: false };
    bd = 7 * k;
    for (let i = 0; i < editPts.length; i++) {
      const n = editPts[(i + 1) % editPts.length];
      const d = dist([(editPts[i][0] + n[0]) / 2, (editPts[i][1] + n[1]) / 2]);
      if (d <= bd) { bd = d; bi = i; }
    }
    if (bi >= 0) return { i: bi, mid: true };
    return null;
  };
  const setEditPts = (t: EditTarget, pts: Pt[]) =>
    t.kind === 'lot'
      ? update((g) => ({ ...g, site: { ...g.site, boundary: pts } }))
      : updateObstacle(t.id, (o) => (o.kind === 'building' ? { ...o, points: pts } : o));
  /** Re-base the frame after the lot changes shape, keeping the map still on screen. */
  const commitLot = (pts: Pt[]) => {
    const dx = -Math.floor(Math.min(...pts.map((q) => q[0])));
    const dy = -Math.floor(Math.min(...pts.map((q) => q[1])));
    update((g) => setBoundary(g, pts));
    if (dx || dy) setUserView({ ...view, ox: view.ox - dx * view.s, oy: view.oy - dy * view.s });
  };
  const finishTrace = (pts: Pt[]) => {
    if (pts.length < 3) return;
    if (tool === 'lot') {
      commitLot(pts);
    } else {
      const id = uid('bld');
      update((gd) => ({ ...gd, site: { ...gd.site, obstacles: [...gd.site.obstacles, { id, kind: 'building', name: 'Building', heightFt: 20, points: pts }] } }));
      setSel({ type: 'obstacle', id });
    }
    setTrace(null);
    setTool('select');
  };
  const addCorner = (x: number, y: number, sx: number, sy: number) => {
    const pts = trace ?? [];
    if (pts.length >= 3 && near(pts[0], sx, sy, 10 * hitK.current)) return finishTrace(pts);
    const q = snapPt(x, y);
    if (pts.length && near(pts[pts.length - 1], sx, sy, 4 * hitK.current)) return; // second click of a double-click
    setTrace([...pts, q]);
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    if (hitK.current > 1) return; // touch: handled as a double tap in onUp
    const r = canvasRef.current!.getBoundingClientRect();
    dblAt(e.clientX - r.left, e.clientY - r.top);
  };
  const dblAt = (sx: number, sy: number) => {
    if (trace) {
      finishTrace(trace);
      return;
    }
    const h = handleAt(sx, sy);
    if (editTarget && editPts && h && !h.mid && editPts.length > 3) {
      const pts = editPts.filter((_, i) => i !== h.i);
      if (editTarget.kind === 'lot') commitLot(pts);
      else setEditPts(editTarget, pts);
    }
  };

  const startPinch = () => {
    const g = gesture.current;
    if (g?.kind === 'photo') setPhotoDrag(null);
    setDraft(null);
    const [a, b] = [...pointers.current.values()];
    gesture.current = { kind: 'pinch', v: view, d0: Math.max(10, Math.hypot(a.sx - b.sx, a.sy - b.sy)), cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2 };
  };

  const onDown = (e: React.PointerEvent) => {
    const p = toFt(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    hitK.current = e.pointerType === 'touch' ? 2.2 : e.pointerType === 'pen' ? 1.5 : 1;
    if (e.pointerType !== 'mouse') {
      pointers.current.set(e.pointerId, { sx: p.sx, sy: p.sy });
      if (pointers.current.size === 2) return startPinch();
      if (pointers.current.size > 2) return;
    }
    if (mapPick) {
      mapPick(p.x, p.y);
      return;
    }
    if (tool === 'select' && editTarget && editPts) {
      const h = handleAt(p.sx, p.sy);
      if (h) {
        gesture.current = { kind: 'vertex', target: editTarget, i: h.mid ? h.i + 1 : h.i, moved: false, sx: p.sx, sy: p.sy, pts: editPts, insertAt: h.mid ? h.i + 1 : undefined };
        return;
      }
    }
    // Corners and trees go down when the finger lifts, so a drag can pan (or a second finger pinch) instead.
    if (tool === 'lot' || (tool === 'building' && trace)) {
      gesture.current = { kind: 'press', mode: 'corner', sx: p.sx, sy: p.sy, x: p.x, y: p.y };
      return;
    }
    if (tool === 'building') {
      gesture.current = { kind: 'press', mode: isTouch ? 'corner' : 'box', sx: p.sx, sy: p.sy, x: p.x, y: p.y };
      return;
    }
    if (tool === 'tree') {
      gesture.current = { kind: 'press', mode: 'tree', sx: p.sx, sy: p.sy, x: p.x, y: p.y };
      return;
    }
    if (tool === 'select') {
      if (step === 'yard' && !site.boundary) {
        gesture.current = { kind: 'photo', sx: p.sx, sy: p.sy, moved: false };
        return;
      }
      if (turnHandle && near(turnHandle.knob, p.sx, p.sy, 11 * hitK.current)) {
        gesture.current = { kind: 'turn', id: turnHandle.bed.id };
        setTurning(true);
        return;
      }
      const h = hitTest(p.x, p.y);
      if (h) {
        setSel(h);
        setInspect(null);
        gesture.current = movable(h) ? { kind: 'move', sel: h, lastX: p.x, lastY: p.y, sx: p.sx, sy: p.sy, started: false } : { kind: 'pan', sx: p.sx, sy: p.sy, v: view, moved: true, x: p.x, y: p.y };
        return;
      }
      gesture.current = { kind: 'pan', sx: p.sx, sy: p.sy, v: view, moved: false, x: p.x, y: p.y };
      return;
    }
    setDraft({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  };

  const onMove = (e: React.PointerEvent) => {
    const p = toFt(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { sx: p.sx, sy: p.sy });
    const g0 = gesture.current;
    if (g0?.kind === 'pinch') {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const d = Math.max(10, Math.hypot(a.sx - b.sx, a.sy - b.sy));
      const cx = (a.sx + b.sx) / 2;
      const cy = (a.sy + b.sy) / 2;
      const s = Math.max(0.4, Math.min(80, g0.v.s * (d / g0.d0)));
      const k = s / g0.v.s;
      // Keep the point that was under the fingers' midpoint under it as they move.
      setUserView({ s, ox: cx - (g0.cx - g0.v.ox) * k, oy: cy - (g0.cy - g0.v.oy) * k });
      return;
    }
    if (g0?.kind === 'dead') return;
    if (e.pointerType === 'mouse' || pointers.current.size) setHover(p);
    const slop = 4 * hitK.current;
    if (draft) {
      setDraft({ ...draft, x1: p.x, y1: p.y });
      return;
    }
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'vertex') {
      if (!g.moved && Math.hypot(p.sx - g.sx, p.sy - g.sy) < slop) return;
      g.moved = true;
      if (g.insertAt != null) {
        g.pts = [...g.pts.slice(0, g.insertAt), [p.x, p.y] as Pt, ...g.pts.slice(g.insertAt)];
        g.insertAt = undefined;
      }
      const pts = g.pts.map((q, i) => (i === g.i ? snapPt(p.x, p.y, q) : q));
      g.pts = pts;
      setEditPts(g.target, pts);
      return;
    }
    if (g.kind === 'press') {
      if (Math.hypot(p.sx - g.sx, p.sy - g.sy) > Math.max(6, slop)) {
        // Dragging with the building tool draws a box; otherwise a drag pans the map.
        if (g.mode === 'box') {
          gesture.current = null;
          setDraft({ x0: g.x, y0: g.y, x1: p.x, y1: p.y });
        } else gesture.current = { kind: 'pan', sx: g.sx, sy: g.sy, v: view, moved: true, x: g.x, y: g.y };
      }
      return;
    }
    if (g.kind === 'pan') {
      const dx = p.sx - g.sx;
      const dy = p.sy - g.sy;
      if (!g.moved && Math.hypot(dx, dy) < slop) return;
      g.moved = true;
      setUserView({ ...g.v, ox: g.v.ox + dx, oy: g.v.oy + dy });
    } else if (g.kind === 'photo') {
      if (!g.moved && Math.hypot(p.sx - g.sx, p.sy - g.sy) < slop) return;
      g.moved = true;
      setPhotoDrag({ dx: (p.sx - g.sx) / view.s, dy: (p.sy - g.sy) / view.s });
    } else if (g.kind === 'turn') {
      const bed = garden.beds.find((b) => b.id === g.id);
      if (!bed) return;
      const [cx, cy] = bedCentre(bed);
      if (Math.hypot(p.x - cx, p.y - cy) * view.s < 8) return; // too close to the middle to tell the angle
      const raw = Math.atan2(p.x - cx, -(p.y - cy)) / DEG;
      // Snaps square to the map, 45°, and to lot lines, walls and fences — Shift/Alt turns freely.
      const deg = e.shiftKey || e.altKey ? normAngle(Math.round(raw * 2) / 2) : snapBedAngle(raw, turnRefs(), 3);
      const next = Math.abs(deg) < 0.01 ? undefined : deg;
      if (next !== bed.rotDeg) updateBed(bed.id, (b) => ({ ...b, rotDeg: next }));
    } else if (g.kind === 'move') {
      if (!g.started && Math.hypot(p.sx - g.sx, p.sy - g.sy) < slop) return;
      g.started = true;
      let dx = p.x - g.lastX;
      let dy = p.y - g.lastY;
      if (g.sel.type === 'bed') {
        const bed = garden.beds.find((b) => b.id === g.sel.id)!;
        const tx = Math.round(bed.x + dx);
        const ty = Math.round(bed.y + dy);
        dx = tx - bed.x;
        dy = ty - bed.y;
        if (!dx && !dy) return;
        updateBed(g.sel.id, (b) => ({ ...b, x: tx, y: ty }));
      } else updateObstacle(g.sel.id, (o) => moveObstacle(o, dx, dy));
      g.lastX += dx;
      g.lastY += dy;
    }
  };

  const onCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (gesture.current?.kind === 'photo') setPhotoDrag(null);
    gesture.current = pointers.current.size ? { kind: 'dead' } : null;
    setDraft(null);
    setTurning(false);
  };

  const onUp = (e: React.PointerEvent) => {
    const wasDown = pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === 'pinch' || g?.kind === 'dead') {
      gesture.current = pointers.current.size ? { kind: 'dead' } : null;
      return;
    }
    gesture.current = null;
    if (g?.kind === 'turn') {
      setTurning(false);
      return;
    }
    // Two quick taps in the same place = double-click (finish a trace, remove a corner).
    const tap = (g?.kind === 'pan' && !g.moved) || g?.kind === 'press' || (g?.kind === 'vertex' && !g.moved) || (g?.kind === 'move' && !g.started);
    if (wasDown && tap && e.pointerType === 'touch') {
      const r = canvasRef.current!.getBoundingClientRect();
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      const lt = lastTap.current;
      if (lt && e.timeStamp - lt.t < 400 && Math.hypot(sx - lt.sx, sy - lt.sy) < 30) {
        lastTap.current = null;
        if (g?.kind === 'press' && g.mode === 'corner' && trace) {
          finishTrace(trace);
          return;
        }
        dblAt(sx, sy);
        return;
      }
      lastTap.current = { t: e.timeStamp, sx, sy };
    }
    if (g?.kind === 'vertex') {
      if (g.target.kind === 'lot' && g.moved) commitLot(g.pts);
      return;
    }
    if (g?.kind === 'press') {
      if (g.mode === 'tree') {
        const id = uid('tree');
        update((gd) => ({ ...gd, site: { ...gd.site, obstacles: [...gd.site.obstacles, { id, kind: 'tree', name: 'Tree', x: g.x, y: g.y, canopyRadiusFt: 10, heightFt: 30, trunkHeightFt: 8, deciduous: true }] } }));
        setSel({ type: 'obstacle', id });
        setTool('select');
        return;
      }
      addCorner(g.x, g.y, g.sx, g.sy);
      return;
    }
    if (g?.kind === 'photo') {
      if (g.moved && photoDrag) {
        const a = siteAnchor(site);
        update((gd) => ({ ...gd, site: { ...gd.site, geo: { ...a, x: a.x + photoDrag.dx, y: a.y + photoDrag.dy } } }));
      }
      setPhotoDrag(null);
      return;
    }
    if (g?.kind === 'pan' && !g.moved) {
      // A click on open ground.
      setSel(null);
      if (step === 'sun' || step === 'beds') setInspect({ x: g.x, y: g.y });
      return;
    }
    if (!draft) return;
    const x = Math.min(draft.x0, draft.x1);
    const y = Math.min(draft.y0, draft.y1);
    const w = Math.abs(draft.x1 - draft.x0);
    const h = Math.abs(draft.y1 - draft.y0);
    setDraft(null);
    if (tool === 'measure') {
      if (Math.hypot(w, h) >= 0.5) setMeasure(draft);
      return;
    }
    if (tool === 'building' && w >= 2 && h >= 2) {
      const id = uid('bld');
      update((gd) => ({ ...gd, site: { ...gd.site, obstacles: [...gd.site.obstacles, { id, kind: 'building', name: 'Building', heightFt: 20, points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] }] } }));
      setSel({ type: 'obstacle', id });
    } else if (tool === 'fence' && Math.hypot(w, h) >= 2) {
      const id = uid('fence');
      update((gd) => ({ ...gd, site: { ...gd.site, obstacles: [...gd.site.obstacles, { id, kind: 'fence', name: 'Fence', x1: draft.x0, y1: draft.y0, x2: draft.x1, y2: draft.y1, heightFt: 6, transmittance: 0 }] } }));
      setSel({ type: 'obstacle', id });
    } else if (tool === 'bed') {
      const bw = w >= 2 ? Math.round(w) : 4;
      const bl = h >= 2 ? Math.round(h) : 8;
      const bed = newBed({ name: `Bed ${garden.beds.length + 1}`, x: Math.round(w >= 2 ? x : x - bw / 2), y: Math.round(h >= 2 ? y : y - bl / 2), widthFt: bw, lengthFt: bl });
      update((gd) => ({ ...gd, beds: [...gd.beds, bed] }));
      setSel({ type: 'bed', id: bed.id });
    }
    setTool('select');
  };

  const deleteSel = () => {
    if (!sel) return;
    // No "are you sure": the toast offers Undo (a confirm was easy to dismiss without reading, and a key press had none at all).
    const bedSel = sel.type === 'bed' ? garden.beds.find((b) => b.id === sel.id) : undefined;
    const obs = sel.type === 'obstacle' ? garden.site.obstacles.find((o) => o.id === sel.id) : undefined;
    const label = bedSel ? `bed “${bedSel.name}” and its plantings` : obs ? `${obs.kind} “${obs.name}”` : 'the selection';
    removeWithUndo(`Deleted ${label}`, (g) => (sel.type === 'bed' ? { ...g, beds: g.beds.filter((b) => b.id !== sel.id) } : { ...g, site: { ...g.site, obstacles: g.site.obstacles.filter((o) => o.id !== sel.id) } }));
    setSel(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      if (trace && !typing) {
        if (e.key === 'Enter') finishTrace(trace);
        if (e.key === 'Backspace' || e.key === 'Delete') {
          e.preventDefault();
          setTrace(trace.length > 1 ? trace.slice(0, -1) : null);
          return;
        }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !typing) deleteSel();
      if (e.key === 'Escape') {
        setTrace(null);
        setSel(null);
        setDraft(null);
        setTool('select');
        setInspect(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const runPlacement = () => {
    if (!sun.season) return;
    setCandidates(findBestPlacements(sun.season, { ...placeOpts, existingBeds: garden.beds, boundary: site.boundary }));
  };
  const addCandidate = (c: PlacementCandidate) => {
    const bed = newBed({ name: `Bed ${garden.beds.length + 1}`, x: Math.round(c.x), y: Math.round(c.y), widthFt: c.widthFt, lengthFt: c.lengthFt });
    update((g) => ({ ...g, beds: [...g.beds, bed] }));
    setCandidates((cs) => cs.filter((x) => x !== c));
    setSel({ type: 'bed', id: bed.id });
  };

  // ---------- hover readout ----------
  const hoverText = useMemo(() => {
    if (!hover || gesture.current || draft || trace || tool !== 'select' || step === 'yard') return null;
    const h = hitTest(hover.x, hover.y);
    if (h?.type === 'obstacle') {
      const o = site.obstacles.find((x) => x.id === h.id);
      if (o) return `${o.name} · ${o.heightFt} ft tall${o.review ? ' · height not checked' : ''}`;
    }
    if (h?.type === 'bed') {
      const b = garden.beds.find((x) => x.id === h.id);
      if (b) return `${b.name} · ${b.widthFt}×${b.lengthFt} ft${sun.season ? ` · ${sampleBedSun(sun.season, b).toFixed(1)} h sun` : ''}`;
    }
    if (showSun && sunMode === 'avg' && sunGrid && inLot(site, hover.x, hover.y)) {
      const hrs = sampleMap(sunGrid, 'sunHours', hover.x, hover.y);
      return `${hrs.toFixed(1)} h of direct sun a day · ${sunCategory(hrs).label}`;
    }
    return null;
  }, [hover, draft, tool, step, site, garden.beds, sun.season, showSun, sunMode, sunGrid]);

  const isMobile = useMediaQuery('(max-width: 900px)');
  const selObstacle = sel?.type === 'obstacle' ? site.obstacles.find((o) => o.id === sel.id) : undefined;
  const selBed = sel?.type === 'bed' ? garden.beds.find((b) => b.id === sel.id) : undefined;
  const scaleFt = niceScale(view.s);
  const tools = STEP_TOOLS[step];
  const overHandle = hover && editPts ? handleAt(hover.sx, hover.sy) : null;
  const overKnob = !!hover && !!turnHandle && near(turnHandle.knob, hover.sx, hover.sy, 11);
  const cursor = mapPick || tool !== 'select' ? 'crosshair' : turning ? 'grabbing' : overKnob ? 'grab' : overHandle ? (overHandle.mid ? 'copy' : 'move') : step === 'yard' && !site.boundary ? (photoDrag ? 'grabbing' : 'grab') : 'default';

  const panelBody = () => {
    switch (step) {
      case 'yard':
        return <YardStep tracing={tool === 'lot'} startTrace={() => { setSel(null); setTrace(null); setTool('lot'); }} />;
      case 'trees':
        return <TreesStep setTool={setTool} tool={tool} onDraft={setGhosts} focusId={focusId} setFocusId={setFocusId} scanOverlay={scanOverlay} setScanOverlay={setScanOverlay} />;
      case 'heights':
        return <HeightsStep sel={sel} onSelect={(id) => setSel({ type: 'obstacle', id })} setFocusId={setFocusId} photoOpen={photoOpen} openPhoto={() => setPhotoOpen(true)} />;
      case 'sun':
        return (
          <SunStep
            mode={sunMode}
            setMode={setSunMode}
            shadowDate={shadowDate}
            setShadowDate={setShadowDate}
            shadowMin={shadowMin}
            setShadowMin={setShadowMin}
            sunUp={shade ? shade.sample.el > 0 : true}
            setMapPick={setMapPick}
            setMarkers={setMarkers}
          />
        );
      case 'beds':
        return (
          <BedsStep
            placeOpts={placeOpts}
            setPlaceOpts={setPlaceOpts}
            run={runPlacement}
            candidates={candidates}
            addCandidate={addCandidate}
            clear={() => setCandidates([])}
            drawBed={() => setTool('bed')}
            onSelect={(id) => setSel({ type: 'bed', id })}
            sel={sel}
          />
        );
    }
  };

  const bedEditorBody = selBed ? (
    <div className="col gap">
      <div className="grid2">
        <Field label="Name"><input value={selBed.name} onChange={(e) => updateBed(selBed.id, (b) => ({ ...b, name: e.target.value }))} /></Field>
        <Field label="Raised height"><NumberInput value={selBed.heightFt} step={0.5} min={0} suffix="ft" onChange={(v) => updateBed(selBed.id, (b) => ({ ...b, heightFt: v }))} /></Field>
        <Field label="Width"><NumberInput value={selBed.widthFt} min={1} max={20} suffix="ft" onChange={(v) => updateBed(selBed.id, (b) => ({ ...b, widthFt: Math.round(v) }))} /></Field>
        <Field label="Length"><NumberInput value={selBed.lengthFt} min={1} max={40} suffix="ft" onChange={(v) => updateBed(selBed.id, (b) => ({ ...b, lengthFt: Math.round(v) }))} /></Field>
      </div>
      <BedTurn bed={selBed} onTurn={(deg) => updateBed(selBed.id, (b) => ({ ...b, rotDeg: Math.abs(normAngle(deg)) < 0.01 ? undefined : normAngle(Math.round(deg * 2) / 2) }))} canDrag={step === 'beds'} />
      {sun.season && <p className="small" style={{ margin: 0 }}>Growing-season sun: <b>{sampleBedSun(sun.season, selBed).toFixed(1)} h/day</b> — {sunCategory(sampleBedSun(sun.season, selBed)).label}</p>}
      <div className="row gap wrap">
        <button className="primary small" onClick={() => { setSelectedBedId(selBed.id); setTab('beds'); }}>Plan plantings →</button>
        <button className="danger small" onClick={deleteSel}>Delete</button>
      </div>
    </div>
  ) : null;

  return (
    <div ref={rootRef} className={`site2 ${photoOpen && !isMobile ? 'with-photo' : ''}`} style={{ height }}>
      {photoOpen && !isMobile && (
        <div className="photo-col">
          <PhotoMeasure
            selId={sel?.type === 'obstacle' ? sel.id : null}
            onSelect={(id) => setSel({ type: 'obstacle', id })}
            setMapPick={setMapPick}
            setMarkers={setMarkers}
            onClose={() => setPhotoOpen(false)}
          />
        </div>
      )}

      <div className="map-pane" ref={paneRef}>
        <canvas
          ref={canvasRef}
          style={{ width: pane.w, height: pane.h, cursor, touchAction: 'none' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onPointerLeave={() => setHover(null)}
          onDoubleClick={onDoubleClick}
          aria-label="Map of your yard"
        />
        <div className="map-float map-tools" role="toolbar" aria-label="Map tools" onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
          const btns = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
          const i = btns.indexOf(document.activeElement as HTMLButtonElement);
          if (i < 0) return;
          e.preventDefault();
          const j = e.key === 'Home' ? 0 : e.key === 'End' ? btns.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length;
          btns[j]?.focus();
        }}>
          {tools.map((t) => (
            <button key={t} className={tool === t ? 'active' : ''} aria-pressed={tool === t} onClick={() => setTool(t)} title={TOOL_INFO[t].hint || undefined}>
              <span className="tool-icon" aria-hidden="true">{step === 'yard' && t === 'select' && !site.boundary ? '✥' : TOOL_INFO[t].icon}</span> {step === 'yard' && t === 'select' && !site.boundary ? 'Move photo' : TOOL_INFO[t].label}
            </button>
          ))}
        </div>
        {tool !== 'select' && (
          <div className="map-float map-hint">
            {TOOL_INFO[tool].hint}
            {trace && trace.length > 0 && <> · {trace.length} corner{trace.length > 1 ? 's' : ''}</>}
            {' · '}
            {trace && trace.length >= 3 && <><button className="link" onClick={() => finishTrace(trace)}>finish</button> · </>}
            {trace && trace.length > 0 && <><button className="link" onClick={() => setTrace(trace.length > 1 ? trace.slice(0, -1) : null)}>undo corner</button> · </>}
            <button className="link" onClick={() => { setTool('select'); setDraft(null); setTrace(null); }}>cancel</button>
          </div>
        )}
        {mapPick && <div className="map-float map-hint">{mapPickHint || `${Click} the same spot on the map`} · <button className="link" onClick={() => setMapPick(null)}>cancel</button></div>}
        <div className="map-float map-zoom">
          <button onClick={() => zoomAt(1.4)} aria-label="Zoom in">+</button>
          <button onClick={() => zoomAt(1 / 1.4)} aria-label="Zoom out">−</button>
          <button onClick={() => setUserView(null)} title="Fit the yard in view" aria-label="Fit the yard in view">⤢</button>
        </div>
        <div className="map-float north" title={`North is ${site.northDeg}° clockwise from up`} aria-label="North arrow">
          <span style={{ transform: `rotate(${site.northDeg}deg)` }}>▲<b>N</b></span>
        </div>
        <div className={`map-float map-legend ${legendOpen ? '' : 'collapsed'}`}>
          <button className="legend-toggle small" onClick={() => setLegendOpen(!legendOpen)} aria-expanded={legendOpen}>{legendOpen ? 'Hide key' : 'Map key'}</button>
          <MapLegend step={step} photo={photoOn} ghosts={!!ghosts?.length} shadowMode={sunMode === 'shadow'} computing={showSun && !sunGrid} traced={!!site.boundary} tracing={tool === 'lot'} editing={editTarget?.kind === 'building'} scan={step === 'trees' && scanOverlay && !!lidar.hf} sunStyle={sunStyle} setSunStyle={setSunStyle} />
          <label className="row gap small"><input type="checkbox" checked={photoOn} onChange={(e) => setPhotoOn(e.target.checked)} /> Aerial photo</label>
        </div>
        <div className="map-float scalebar" aria-hidden="true">
          <span style={{ width: scaleFt * view.s }} />
          {scaleFt} ft
        </div>
        {hoverText && hover && (
          <div className="map-readout" style={{ left: Math.min(hover.sx + 14, pane.w - 260), top: hover.sy + 16 }}>{hoverText}</div>
        )}
        {photoOn && <div className="attribution">{IMAGERY_ATTRIBUTION}</div>}
      </div>

      <aside className="step-panel">
        <nav className={`steps ${allDone ? 'as-tabs' : ''}`} aria-label={allDone ? 'Site & sun' : 'Steps'} onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
          const btns = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
          const i = btns.indexOf(document.activeElement as HTMLButtonElement);
          if (i < 0) return;
          e.preventDefault();
          const j = e.key === 'Home' ? 0 : e.key === 'End' ? btns.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length;
          btns[j]?.focus();
        }}>
          {steps.map((s, i) => (
            <button key={s.id} className={`step ${s.id === step ? 'active' : ''} ${s.done && !allDone ? 'done' : ''}`} aria-current={s.id === step ? (allDone ? 'true' : 'step') : undefined} onClick={() => goStep(s.id)}>
              {!allDone && <span className="step-num" aria-hidden="true">{s.done ? '✓' : i + 1}</span>}
              <span className="step-label">{STEP_LABEL[s.id]}</span>
              {s.done && !allDone && <span className="visually-hidden"> (done)</span>}
            </button>
          ))}
        </nav>
        <div className="step-body">
          {!isMobile && selObstacle && (
            <section className="section site-sel-panel">
              <div className="row between">
                <h3>{selObstacle.name}</h3>
                <button className="link" onClick={() => setSel(null)} aria-label="Close">✕</button>
              </div>
              <ObstacleEditor o={selObstacle} onChange={(fn) => updateObstacle(selObstacle.id, fn)} />
              <button className="danger small" style={{ alignSelf: 'flex-start' }} onClick={deleteSel}>Delete</button>
            </section>
          )}
          {!isMobile && selBed && (
            <section className="section site-sel-panel">
              <div className="row between">
                <h3>{selBed.name}</h3>
                <button className="link" onClick={() => setSel(null)} aria-label="Close">✕</button>
              </div>
              {bedEditorBody}
            </section>
          )}
          {measure && (
            <MeasurePanel m={measure} onClose={() => setMeasure(null)} hasUnderlay={!!site.underlay} onCalibrate={(real) => {
              const u = site.underlay;
              if (!u) return;
              const k = real / Math.hypot(measure.x1 - measure.x0, measure.y1 - measure.y0);
              update((g) => ({ ...g, site: { ...g.site, underlay: { ...u, widthFt: u.widthFt * k, x: measure.x0 - (measure.x0 - u.x) * k, y: measure.y0 - (measure.y0 - u.y) * k } } }));
              setMeasure({ x0: measure.x0, y0: measure.y0, x1: measure.x0 + (measure.x1 - measure.x0) * k, y1: measure.y0 + (measure.y1 - measure.y0) * k });
            }} />
          )}
          {!isMobile && inspect ? <PointInspector x={inspect.x} y={inspect.y} onClose={() => setInspect(null)} /> : panelBody()}
        </div>
        {!allDone && (
          <footer className="step-nav">
            <button onClick={() => goStep(STEP_IDS[stepIdx - 1])} disabled={stepIdx === 0}>← Back</button>
            <button className="primary" onClick={next}>
              {stepIdx < STEP_IDS.length - 1 ? `Next: ${STEP_LABEL[STEP_IDS[stepIdx + 1]]} →` : 'Plan what to grow →'}
            </button>
          </footer>
        )}
      </aside>

      {isMobile && (
        <>
          <BottomSheet open={!!selObstacle} onClose={() => setSel(null)} title={selObstacle?.name ?? ''}>
            {selObstacle && (
              <div className="col gap">
                <ObstacleEditor o={selObstacle} onChange={(fn) => updateObstacle(selObstacle.id, fn)} />
                <button className="danger small" style={{ alignSelf: 'flex-start' }} onClick={deleteSel}>Delete</button>
              </div>
            )}
          </BottomSheet>
          <BottomSheet open={!!selBed} onClose={() => setSel(null)} title={selBed?.name ?? ''}>
            {bedEditorBody}
          </BottomSheet>
          <BottomSheet open={!!inspect} onClose={() => setInspect(null)} title={inspect ? `Sun at (${inspect.x.toFixed(0)}, ${inspect.y.toFixed(0)}) ft` : ''}>
            {inspect && <PointInspector x={inspect.x} y={inspect.y} onClose={() => setInspect(null)} inSheet />}
          </BottomSheet>
          <BottomSheet open={photoOpen} onClose={() => setPhotoOpen(false)} title="Measure from photo">
            {photoOpen && (
              <PhotoMeasure
                selId={sel?.type === 'obstacle' ? sel.id : null}
                onSelect={(id) => setSel({ type: 'obstacle', id })}
                setMapPick={setMapPick}
                setMarkers={setMarkers}
                onClose={() => setPhotoOpen(false)}
              />
            )}
          </BottomSheet>
        </>
      )}
    </div>
  );
}

// ---------- legend ----------

function MapLegend({ step, photo, ghosts, shadowMode, computing, traced, tracing, editing, scan, sunStyle, setSunStyle }: {
  scan?: boolean;
  sunStyle: 'heat' | 'shade';
  setSunStyle: (s: 'heat' | 'shade') => void;
  step: SetupStepId;
  photo: boolean;
  ghosts: boolean;
  shadowMode: boolean;
  computing: boolean;
  traced: boolean;
  tracing: boolean;
  editing: boolean;
}) {
  if (step === 'yard') {
    if (tracing) return <div className="small"><b>{Click} each corner</b> of your property on the photo. {Click} the first corner (yellow) to finish. {isTouch ? 'Pinch' : 'Scroll'} to zoom.</div>;
    if (traced) return <div className="small"><b>Drag a corner</b> to adjust · drag a <b>+</b> to add one · double-{click} a corner to remove it.</div>;
    return <div className="small">Find your address, then <b>trace your lot</b> on the photo. {isTouch ? 'Pinch' : 'Scroll'} or use +/− to zoom.</div>;
  }
  if (editing) return <div className="small"><b>Drag a corner</b> to reshape the building · drag a <b>+</b> to add a corner · double-{click} a corner to remove it.</div>;
  if (step === 'sun' || step === 'beds') {
    if (computing) return <div className="small">Working out the sun…</div>;
    if (shadowMode) return <div className="small"><span className="lg-shade" /> Shadow at the chosen time · <span className="lg-sun-dot" /> sun direction</div>;
    const line = sunStyle === 'heat' ? ' on-heat' : '';
    return (
      <div className="small legend-sun">
        <div className="row between gap wrap">
          <b>Hours of direct sun a day</b>
          <div className="segmented small heat-toggle" role="radiogroup" aria-label="Map style">
            <button role="radio" aria-checked={sunStyle === 'heat'} className={sunStyle === 'heat' ? 'active' : ''} onClick={() => setSunStyle('heat')}>Heatmap</button>
            <button role="radio" aria-checked={sunStyle === 'shade'} className={sunStyle === 'shade' ? 'active' : ''} onClick={() => setSunStyle('shade')}>Shade</button>
          </div>
        </div>
        {sunStyle === 'heat' ? (
          <div className="heat-legend" aria-label="Colour scale from 0 to 10 or more hours">
            <span className="lg-heat" style={{ background: HEAT_CSS }} />
            <div className="heat-ticks tabular"><span>0</span><span>2</span><span>4</span><span>6</span><span>8</span><span>10+ h</span></div>
            <div className="heat-bands muted"><span>shade</span><span>part shade</span><span>part sun</span><span>full sun</span></div>
          </div>
        ) : (
          <div className="row gap"><span className="lg-ramp" /> <span>darker = fewer hours of sun</span></div>
        )}
        <div className="row gap"><span className={`lg-line${line}`} /> 6 h line: full sun inside</div>
        <div className="row gap"><span className={`lg-line dashed${line}`} /> 4 h line: part sun inside</div>
      </div>
    );
  }
  return (
    <div className="small legend-items">
      {scan && <span className="lg-scan-row"><span className="lg-scan" /> scan height 0 → 100 ft+ · <span className="lg-roof" /> roof</span>}
      <span><span className={`lg-box ${photo ? 'on-photo' : ''}`} /> building</span>
      <span><span className="lg-circle" /> tree</span>
      <span><span className="lg-fence" /> fence</span>
      <span><span className="lg-box dashed" /> height to check</span>
      {ghosts && <span><span className="lg-box draft" /> found (not added yet)</span>}
    </div>
  );
}

// ---------- steps ----------

function StepIntro({ title, sub, help }: { title: string; sub?: string; help?: React.ReactNode }) {
  return (
    <div className="step-intro-head">
      <div className="row gap">
        <h2 className="step-title">{title}</h2>
        {help}
      </div>
      {sub && <p className="muted small" style={{ margin: '2px 0 0' }}>{sub}</p>}
    </div>
  );
}

function YardStep({ tracing, startTrace }: { tracing: boolean; startTrace: () => void }) {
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
  const search = async (e: React.FormEvent) => {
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

function TreesStep({ setTool, tool, onDraft, focusId, setFocusId, scanOverlay, setScanOverlay }: {
  scanOverlay: boolean;
  setScanOverlay: (v: boolean) => void;
  setTool: (t: Tool) => void;
  tool: Tool;
  onDraft: (d: DraftItem[] | null) => void;
  focusId: string | null;
  setFocusId: (id: string | null) => void;
}) {
  const { garden } = useGarden();
  const n = garden.site.obstacles.length;
  // With the laser scan supplying the shade, traced trees and buildings are reference only (fences still
  // cast shade): the scan's panel shrinks to a status line and the other two ways fold into one section.
  const scanOn = garden.site.shadeSource === 'lidar' && !!garden.site.lidar;
  const [tracedOpen, setTracedOpen] = useState(false);
  const maps = (title: string) => (
    <>
      <h3 className="sub">{title}</h3>
      <p className="small muted">Trees from a satellite tree-height map, buildings from OpenStreetMap.</p>
      <SurveyPanel onDraft={onDraft} focusId={focusId} setFocusId={setFocusId} />
    </>
  );
  const draw = (title: string) => (
    <>
      <h3 className="sub">{title}</h3>
      <div className="row gap wrap">
        {(['building', 'tree', 'fence'] as const).map((t) => (
          <button key={t} className={tool === t ? 'active' : ''} onClick={() => setTool(t)}>{TOOL_INFO[t].icon} {TOOL_INFO[t].label}</button>
        ))}
      </div>
      <p className="small muted">{Click} anything on the map to edit or delete it; drag to move it.</p>
    </>
  );
  return (
    <>
      <StepIntro
        title="Trees & buildings"
        sub="Add nearby trees, houses, and fences that cast shade."
      />
      {scanOn ? (
        <>
          <LidarPanel overlay={scanOverlay} setOverlay={setScanOverlay} compact />
          <details className="sub-details traced-tools" open={tracedOpen || tool !== 'select'} onToggle={(e) => setTracedOpen(e.currentTarget.open)}>
            <summary className="small"><b>Add or edit traced shapes</b> — fences still cast shade; trees and buildings are kept for reference</summary>
            {maps('Find them from maps')}
            {draw('Draw them on the photo')}
          </details>
        </>
      ) : (
        <>
          <h3 className="sub">Measure them with a laser scan</h3>
          <LidarPanel overlay={scanOverlay} setOverlay={setScanOverlay} />
          {maps('Or find them from maps')}
          {draw('Or draw them on the photo')}
        </>
      )}
      <p className="small">{n ? `${n} on the map so far.` : 'Nothing on the map yet.'}</p>
    </>
  );
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** "on your lot" or the compass direction from the lot, e.g. "south-west". */
function whereIs(site: Site, o: Obstacle) {
  const [x, y] = obstacleCentre(o);
  if (x >= 0 && y >= 0 && x <= site.widthFt && y <= site.depthFt) return 'on your lot';
  const dx = x - site.widthFt / 2;
  const dy = y - site.depthFt / 2;
  // Map bearing of the offset, then relative to true north (northDeg is the map bearing of north).
  const bearing = (Math.atan2(dx, -dy) * 180) / Math.PI - site.northDeg;
  return `${COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]} of the lot`;
}

function HeightsStep({ sel, onSelect, setFocusId, photoOpen, openPhoto }: { sel: Sel; onSelect: (id: string) => void; setFocusId: (id: string | null) => void; photoOpen: boolean; openPhoto: () => void }) {
  const { garden, update } = useGarden();
  const obs = [...garden.site.obstacles].sort((a, b) => Number(!!b.review) - Number(!!a.review) || b.heightFt - a.heightFt);
  const toCheck = obs.filter((o) => o.review).length;
  const set = (id: string, patch: Partial<Obstacle>) =>
    update((g) => ({ ...g, site: { ...g.site, obstacles: g.site.obstacles.map((o) => (o.id === id ? ({ ...o, ...patch } as Obstacle) : o)) } }));
  return (
    <>
      <StepIntro
        title="Heights"
        sub={toCheck > 0 ? `${toCheck} imported estimate${toCheck === 1 ? '' : 's'} marked ? to review.` : 'Check heights, especially south of your beds.'}
        help={
          <HelpTip label="Why obstacle heights matter">
            <p>A shadow is as long as the obstacle is tall. Review any imported heights marked ?, or measure them from a tilted photo.</p>
          </HelpTip>
        }
      />
      {obs.length === 0 ? (
        <p className="muted">Nothing on the map yet — go back a step to add trees and buildings.</p>
      ) : (
        <ul className="height-list">
          {obs.map((o) => (
            <li key={o.id} className={sel?.type === 'obstacle' && sel.id === o.id ? 'focus' : ''} onMouseEnter={() => setFocusId(o.id)} onMouseLeave={() => setFocusId(null)}>
              <button className="link grow name" onClick={() => onSelect(o.id)}>
                {o.name}
                {o.review && <span className="check-ink"> ?</span>}
                <span className="muted small meta">{whereIs(garden.site, o)}{o.kind === 'tree' ? ` · ${Math.round(o.canopyRadiusFt * 2)} ft wide` : ''}</span>
              </button>
              <NumberInput value={o.heightFt} min={1} step={1} suffix="ft" onChange={(v) => set(o.id, { heightFt: v, review: undefined })} />
              {o.review ? <button className="small" onClick={() => set(o.id, { review: undefined })} title="This height looks right">✓ OK</button> : <span className="ok-mark" aria-label="checked">✓</span>}
            </li>
          ))}
        </ul>
      )}
      {toCheck > 1 && (
        <button className="small" onClick={() => update((g) => ({ ...g, site: { ...g.site, obstacles: g.site.obstacles.map((o) => (o.review ? { ...o, review: undefined } : o)) } }))}>
          They all look right
        </button>
      )}
      <h3 className="sub">Not sure? Measure from a photo</h3>
      <p className="small muted">Take a tilted 3D screenshot of your yard in Google Earth (or a photo from upstairs), match 4 ground points with the map, then click the tops of trees and roofs.</p>
      {!photoOpen && <button onClick={openPhoto}>Open photo measure</button>}
      {photoOpen && <p className="small">The photo panel is open beside the map.</p>}
    </>
  );
}

function SunStep({ mode, setMode, shadowDate, setShadowDate, shadowMin, setShadowMin, sunUp, setMapPick, setMarkers }: {
  setMapPick: (fn: ((x: number, y: number) => void) | null, hint?: string) => void;
  setMarkers: (m: MapMarker[] | null) => void;
  mode: 'avg' | 'shadow';
  setMode: (m: 'avg' | 'shadow') => void;
  shadowDate: string;
  setShadowDate: (d: string) => void;
  shadowMin: number;
  setShadowMin: (m: number) => void;
  sunUp: boolean;
}) {
  const { sun, setSunPeriod } = useGarden();
  const hhmm = (m: number) => {
    const h = Math.floor(m / 60);
    return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  };
  return (
    <>
      <StepIntro
        title="Sun"
        sub="Tap any spot on the map for its daily and yearly sun."
        help={
          <HelpTip label="Reading the sun heatmap">
            <p>Dark amber is shade, bright yellow is full sun. Inside the solid line is 6+ h (full sun); between solid and dashed is 4–6 h (part sun).</p>
          </HelpTip>
        }
      />
      <div className="segmented" role="radiogroup" aria-label="Sun view">
        <button role="radio" aria-checked={mode === 'avg'} className={mode === 'avg' ? 'active' : ''} onClick={() => setMode('avg')}>Hours of sun</button>
        <button role="radio" aria-checked={mode === 'shadow'} className={mode === 'shadow' ? 'active' : ''} onClick={() => setMode('shadow')}>Shadows at a time</button>
      </div>
      {mode === 'avg' ? (
        <>
          <Field label="Averaged over">
            <select value={sun.period} onChange={(e) => setSunPeriod(e.target.value as SunPeriod)}>
              {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </Field>
          {sun.period === 'date' && <input type="date" value={sun.date} onChange={(e) => e.target.value && setSunPeriod('date', e.target.value)} aria-label="Date" />}
          {sun.computing && <p className="small muted">Working it out… {Math.round(sun.progress * 100)}%</p>}
          <ul className="sun-key small">
            <li><b>Inside the solid line — 6 h or more:</b> full sun. Tomatoes, peppers, squash, beans, most herbs.</li>
            <li><b>Between the lines — 4 to 6 h:</b> part sun. Lettuce, greens, peas, roots.</li>
            <li><b>Darker than that:</b> shade-tolerant plants only.</li>
          </ul>
          <p className="small">{isTouch ? '' : 'Hover the map to read any spot. '}<b>{Click} a spot</b> for its sun through the day and year.</p>
        </>
      ) : (
        <>
          <div className="grid2">
            <Field label="Date"><input type="date" value={shadowDate} onChange={(e) => e.target.value && setShadowDate(e.target.value)} /></Field>
            <Field label="Time"><span className="tabular">{hhmm(shadowMin)}{!sunUp && ' — sun is down'}</span></Field>
          </div>
          <input type="range" min={0} max={1439} step={5} value={shadowMin} onChange={(e) => setShadowMin(+e.target.value)} aria-label="Time of day" className="full" />
          <p className="small muted">Slide through the day to watch the shadows move. The yellow dot shows where the sun is.</p>
        </>
      )}
      <h3 className="sub">Sky photos (360°)</h3>
      <SkyPhotosPanel setMapPick={setMapPick} setMarkers={setMarkers} />
    </>
  );
}

function BedsStep({ placeOpts, setPlaceOpts, run, candidates, addCandidate, clear, drawBed, onSelect, sel }: {
  placeOpts: { widthFt: number; lengthFt: number; targetHours: number; count: number };
  setPlaceOpts: (o: { widthFt: number; lengthFt: number; targetHours: number; count: number }) => void;
  run: () => void;
  candidates: PlacementCandidate[];
  addCandidate: (c: PlacementCandidate) => void;
  clear: () => void;
  drawBed: () => void;
  onSelect: (id: string) => void;
  sel: Sel;
}) {
  const { garden, sun } = useGarden();
  return (
    <>
      <StepIntro
        title="Beds"
        sub="Find the sunniest spots or draw beds directly."
      />
      <h3 className="sub">Find the sunniest spots</h3>
      <div className="grid2">
        <Field label="Bed width"><NumberInput value={placeOpts.widthFt} min={1} suffix="ft" onChange={(v) => setPlaceOpts({ ...placeOpts, widthFt: Math.round(v) })} /></Field>
        <Field label="Bed length"><NumberInput value={placeOpts.lengthFt} min={1} suffix="ft" onChange={(v) => setPlaceOpts({ ...placeOpts, lengthFt: Math.round(v) })} /></Field>
      </div>
      <div className="row gap wrap">
        <button className="primary" onClick={run} disabled={!sun.season}>{sun.season ? 'Find spots' : 'Working out the sun…'}</button>
        <button onClick={drawBed}>▦ Draw a bed</button>
      </div>
      {candidates.length > 0 && (
        <>
          <ol className="candidates">
            {candidates.map((c, i) => (
              <li key={i}>
                <span className="badge-num">{i + 1}</span>
                <div className="grow">
                  <b className="tabular">{c.meanSun.toFixed(1)} h</b> of sun <span className="muted small">(at least {c.minSun.toFixed(1)} h everywhere in the bed)</span>
                </div>
                <button onClick={() => addCandidate(c)}>Add</button>
              </li>
            ))}
          </ol>
          <button className="link small" onClick={clear}>Clear suggestions</button>
        </>
      )}
      <h3 className="sub">Your beds</h3>
      {garden.beds.length === 0 ? (
        <p className="small muted">None yet.</p>
      ) : (
        <ul className="height-list">
          {garden.beds.map((b) => (
            <li key={b.id} className={sel?.type === 'bed' && sel.id === b.id ? 'focus' : ''}>
              <button className="link grow name" onClick={() => onSelect(b.id)}>{b.name}</button>
              <span className="small muted tabular">{b.widthFt}×{b.lengthFt} ft{sun.season ? ` · ${sampleBedSun(sun.season, b).toFixed(1)} h sun` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
