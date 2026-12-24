// Mouse, pen and fingers on the map. A press becomes one gesture, decided by what it lands on and the tool
// in hand, and stays that gesture until it is let go.
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import type { Garden, Pt } from '../../../../core/model/types.ts';
import { clamp, DEG } from '../../../../core/shared/util.ts';
import { bedCentre, normAngle, snapBedAngle } from '../../../../core/site/bedgeo.ts';
import { boxAt, newBuilding, newFence, newTree, type ThingRef } from '../../../../core/site/edit.ts';
import { siteAnchor } from '../../../../core/site/geo.ts';
import { setBoundary } from '../../../../core/site/lot.ts';
import { outlineHandleAt, snapToCorner, thingAt, turnReferences } from '../../../../core/site/pick.ts';
import { isTouch } from '../../../touch.ts';
import type { SiteEditor, Span } from '../useSiteEditor.ts';
import type { TurnHandle } from './paintThings.ts';
import type { MapView } from './pen.ts';

/** An outline whose corners can be dragged: the traced lot, or the selected building. */
export interface Outline {
  target: 'lot' | { building: string };
  points: Pt[];
}

type Gesture =
  | { kind: 'pan'; view: MapView; moved: boolean }
  | { kind: 'photo'; moved: boolean }
  | { kind: 'move'; ref: ThingRef; lastX: number; lastY: number; moved: boolean }
  | { kind: 'turn'; id: string }
  /** `insert`: a + handle, which becomes a corner once the drag starts. */
  | { kind: 'corner'; outline: Outline; i: number; insert: boolean; moved: boolean }
  /** Puts down a corner or a tree when let go; a drag makes it a box (building, with a mouse) or pans. */
  | { kind: 'press'; tool: 'corner' | 'tree'; box: boolean }
  /** Two fingers: pinch to zoom, drag to pan. */
  | { kind: 'pinch'; view: MapView; apart: number; cx: number; cy: number }
  /** The rest of a pinch, after one finger lifts. */
  | { kind: 'spent' };

interface Point {
  sx: number;
  sy: number;
  x: number;
  y: number;
}

interface Options {
  canvas: RefObject<HTMLCanvasElement | null>;
  garden: Garden;
  update: (fn: (g: Garden) => Garden) => void;
  editor: SiteEditor;
  view: MapView;
  setView: (v: MapView) => void;
  outline: Outline | null;
  turn: TurnHandle | null;
}

/** How much bigger targets are for a finger or a pen than for a mouse. */
const REACH = { touch: 2.2, pen: 1.5, mouse: 1 } as const;
const DOUBLE_TAP_MS = 400;

export function useMapPointer({ canvas, garden, update, editor, view, setView, outline, turn }: Options) {
  const { site } = garden;
  const { tool, setTool, step, select, mapPick } = editor;
  const [draft, setDraft] = useState<Span | null>(null);
  const [trace, setTrace] = useState<Pt[] | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const [photoDrag, setPhotoDrag] = useState<{ dx: number; dy: number } | null>(null);
  const [turning, setTurning] = useState(false);
  const gesture = useRef<{ from: Point; now: Gesture } | null>(null);
  const fingers = useRef(new Map<number, { sx: number; sy: number }>());
  const reach = useRef<number>(isTouch ? REACH.touch : REACH.mouse);
  const lastTap = useRef<{ at: number; sx: number; sy: number } | null>(null);

  // Changing tool or step drops what was half drawn.
  const [drawingWith, setDrawingWith] = useState(tool + step);
  if (drawingWith !== tool + step) {
    setDrawingWith(tool + step);
    setTrace(null);
    setDraft(null);
  }

  const point = (e: { clientX: number; clientY: number }): Point => {
    const box = canvas.current!.getBoundingClientRect();
    const [sx, sy] = [e.clientX - box.left, e.clientY - box.top];
    return { sx, sy, x: (sx - view.ox) / view.s, y: (sy - view.oy) / view.s };
  };
  const feet = (pixels: number) => (pixels * reach.current) / view.s;
  const near = ([x, y]: Pt, p: Point, pixels: number) => Math.hypot(x - p.x, y - p.y) <= feet(pixels);
  const far = (a: Point, b: Point, pixels: number) => Math.hypot(a.sx - b.sx, a.sy - b.sy) >= pixels;
  const snap = (p: Point, skip?: Pt) => snapToCorner(site, p.x, p.y, (9 * Math.min(reach.current, 1.6)) / view.s, trace ?? [], skip);
  const handleAt = (p: Point) => outline && outlineHandleAt(outline.points, p.x, p.y, feet(8));
  /** What can be dragged about in this step; elsewhere a drag pans. */
  const movable = (ref: ThingRef) => step === (ref.type === 'bed' ? 'beds' : 'trees');

  /** The lot's frame is re-based on its outline: keep the map still on screen. */
  const setLot = (points: Pt[]) => {
    const dx = -Math.floor(Math.min(...points.map((p) => p[0])));
    const dy = -Math.floor(Math.min(...points.map((p) => p[1])));
    update((g) => setBoundary(g, points));
    if (dx || dy) setView({ ...view, ox: view.ox - dx * view.s, oy: view.oy - dy * view.s });
  };
  const setOutline = ({ target }: Outline, points: Pt[], done = false) => {
    if (target !== 'lot') editor.updateObstacle(target.building, (o) => (o.kind === 'building' ? { ...o, points } : o));
    else if (done) setLot(points);
    else update((g) => ({ ...g, site: { ...g.site, boundary: points } }));
  };

  const finishTrace = () => {
    if (!trace || trace.length < 3) return;
    if (tool === 'lot') setLot(trace);
    else editor.add(newBuilding(trace));
    setTrace(null);
    setTool('select');
  };
  const undoCorner = () => setTrace(trace && trace.length > 1 ? trace.slice(0, -1) : null);
  const addCorner = (p: Point) => {
    const corners = trace ?? [];
    if (corners.length >= 3 && near(corners[0], p, 10)) return finishTrace();
    if (corners.length && near(corners[corners.length - 1], p, 4)) return; // the second click of a double-click
    setTrace([...corners, snap(p)]);
  };
  const doubleClick = (p: Point) => {
    if (trace) return finishTrace();
    const h = handleAt(p);
    if (outline && h && !h.mid && outline.points.length > 3) setOutline(outline, outline.points.filter((_, i) => i !== h.i), true);
  };

  /** The gesture a press on the map starts. Null: the tool draws a line or a box instead. */
  const pressed = (p: Point): Gesture | null => {
    if (tool === 'lot' || (tool === 'building' && trace)) return { kind: 'press', tool: 'corner', box: false };
    if (tool === 'building') return { kind: 'press', tool: 'corner', box: !isTouch };
    if (tool === 'tree') return { kind: 'press', tool: 'tree', box: false };
    if (tool !== 'select') return null;
    const h = handleAt(p);
    if (outline && h) return { kind: 'corner', outline, i: h.mid ? h.i + 1 : h.i, insert: h.mid, moved: false };
    if (step === 'yard' && !site.boundary) return { kind: 'photo', moved: false };
    if (turn && near(turn.knob, p, 11)) return { kind: 'turn', id: turn.bed.id };
    const ref = thingAt(garden, p.x, p.y, feet(6));
    if (!ref) return { kind: 'pan', view, moved: false };
    select(ref);
    return movable(ref) ? { kind: 'move', ref, lastX: p.x, lastY: p.y, moved: false } : { kind: 'pan', view, moved: true };
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = point(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    reach.current = REACH[e.pointerType as keyof typeof REACH] ?? 1;
    if (e.pointerType !== 'mouse') {
      fingers.current.set(e.pointerId, p);
      if (fingers.current.size > 2) return;
      if (fingers.current.size === 2) {
        const [a, b] = [...fingers.current.values()];
        setPhotoDrag(null);
        setDraft(null);
        gesture.current = { from: p, now: { kind: 'pinch', view, apart: Math.max(10, Math.hypot(a.sx - b.sx, a.sy - b.sy)), cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2 } };
        return;
      }
    }
    if (mapPick) return mapPick.pick(p.x, p.y);
    const now = pressed(p);
    if (now?.kind === 'turn') setTurning(true);
    if (now) gesture.current = { from: p, now };
    else setDraft({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  };

  const pinch = (g: Extract<Gesture, { kind: 'pinch' }>) => {
    if (fingers.current.size < 2) return;
    const [a, b] = [...fingers.current.values()];
    const s = clamp((g.view.s * Math.max(10, Math.hypot(a.sx - b.sx, a.sy - b.sy))) / g.apart, 0.4, 80);
    const k = s / g.view.s;
    // The point that was between the fingers stays between them.
    setView({ s, ox: (a.sx + b.sx) / 2 - (g.cx - g.view.ox) * k, oy: (a.sy + b.sy) / 2 - (g.cy - g.view.oy) * k });
  };

  const turnBed = (id: string, p: Point, freely: boolean) => {
    const bed = garden.beds.find((b) => b.id === id);
    if (!bed) return;
    const [cx, cy] = bedCentre(bed);
    if (Math.hypot(p.x - cx, p.y - cy) * view.s < 8) return; // too close to the middle to tell the angle
    const deg = Math.atan2(p.x - cx, -(p.y - cy)) / DEG;
    const turned = freely ? normAngle(Math.round(deg * 2) / 2) : snapBedAngle(deg, turnReferences(garden, id), 3);
    if (turned !== (bed.rotDeg ?? 0)) editor.updateBed(id, (b) => ({ ...b, rotDeg: Math.abs(turned) < 0.01 ? undefined : turned }));
  };

  const moveThing = (g: Extract<Gesture, { kind: 'move' }>, p: Point) => {
    let [dx, dy] = [p.x - g.lastX, p.y - g.lastY];
    const bed = g.ref.type === 'bed' && garden.beds.find((b) => b.id === g.ref.id);
    // Beds stay on the one-foot grid.
    if (bed) [dx, dy] = [Math.round(bed.x + dx) - bed.x, Math.round(bed.y + dy) - bed.y];
    editor.move(g.ref, dx, dy);
    g.lastX += dx;
    g.lastY += dy;
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = point(e);
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, p);
    if (e.pointerType === 'mouse' || fingers.current.size) setHover(p);
    if (draft) return setDraft({ ...draft, x1: p.x, y1: p.y });
    if (!gesture.current) return;
    const { from, now: g } = gesture.current;
    const slop = 4 * reach.current;
    if (g.kind === 'pinch') return pinch(g);
    if (g.kind === 'turn') return turnBed(g.id, p, e.shiftKey || e.altKey);
    if (g.kind === 'spent') return;
    if (g.kind === 'press') {
      if (!far(p, from, Math.max(6, slop))) return;
      if (g.box) {
        gesture.current = null;
        setDraft({ x0: from.x, y0: from.y, x1: p.x, y1: p.y });
      } else gesture.current.now = { kind: 'pan', view, moved: true };
      return;
    }
    if (!g.moved && !far(p, from, slop)) return;
    g.moved = true;
    if (g.kind === 'pan') setView({ ...g.view, ox: g.view.ox + p.sx - from.sx, oy: g.view.oy + p.sy - from.sy });
    else if (g.kind === 'photo') setPhotoDrag({ dx: p.x - from.x, dy: p.y - from.y });
    else if (g.kind === 'move') moveThing(g, p);
    else {
      if (g.insert) g.outline = { ...g.outline, points: g.outline.points.toSpliced(g.i, 0, [p.x, p.y]) };
      g.insert = false;
      g.outline = { ...g.outline, points: g.outline.points.map((q, i) => (i === g.i ? snap(p, q) : q)) };
      setOutline(g.outline, g.outline.points);
    }
  };

  /** Two quick taps in one place stand in for a double-click. */
  const isDoubleTap = (e: PointerEvent, p: Point) => {
    const last = lastTap.current;
    const double = !!last && e.timeStamp - last.at < DOUBLE_TAP_MS && Math.hypot(p.sx - last.sx, p.sy - last.sy) < 30;
    lastTap.current = double ? null : { at: e.timeStamp, sx: p.sx, sy: p.sy };
    return double;
  };

  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = point(e);
    fingers.current.delete(e.pointerId);
    const held = gesture.current;
    gesture.current = null;
    setTurning(false);
    if (draft) return finishDraft(draft);
    if (!held) return;
    const { from, now: g } = held;
    if (g.kind === 'pinch' || g.kind === 'spent') {
      if (fingers.current.size) gesture.current = { from, now: { kind: 'spent' } };
      return;
    }
    const still = g.kind === 'press' || (g.kind !== 'turn' && !g.moved);
    if (still && e.pointerType === 'touch' && isDoubleTap(e, p)) return doubleClick(p);
    if (g.kind === 'press') return g.tool === 'tree' ? editor.add(newTree(from.x, from.y)) : addCorner(from);
    if (g.kind === 'corner' && g.moved && g.outline.target === 'lot') setLot(g.outline.points);
    if (g.kind === 'photo') {
      const a = siteAnchor(site);
      if (photoDrag) update((gd) => ({ ...gd, site: { ...gd.site, geo: { ...a, x: a.x + photoDrag.dx, y: a.y + photoDrag.dy } } }));
      setPhotoDrag(null);
    }
    if (g.kind === 'pan' && !g.moved) {
      select(null);
      if (step === 'sun' || step === 'beds') editor.setInspect({ x: from.x, y: from.y });
    }
  };

  const finishDraft = (d: Span) => {
    setDraft(null);
    const [x, y] = [Math.min(d.x0, d.x1), Math.min(d.y0, d.y1)];
    const [w, h] = [Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)];
    if (tool === 'measure') return void (Math.hypot(w, h) >= 0.5 && editor.setMeasure(d));
    if (tool === 'building' && w >= 2 && h >= 2) editor.add(newBuilding(boxAt(x, y, w, h)));
    else if (tool === 'fence' && Math.hypot(w, h) >= 2) editor.add(newFence(d.x0, d.y0, d.x1, d.y1));
    else if (tool === 'bed') {
      // A click without a drag puts down a 4×8 around it.
      const [widthFt, lengthFt] = [w >= 2 ? Math.round(w) : 4, h >= 2 ? Math.round(h) : 8];
      editor.addBed({ x: Math.round(w >= 2 ? x : x - widthFt / 2), y: Math.round(h >= 2 ? y : y - lengthFt / 2), widthFt, lengthFt });
    }
    setTool('select');
  };

  const onPointerCancel = (e: PointerEvent) => {
    fingers.current.delete(e.pointerId);
    gesture.current = fingers.current.size && gesture.current ? { from: gesture.current.from, now: { kind: 'spent' } } : null;
    setPhotoDrag(null);
    setDraft(null);
    setTurning(false);
  };
  const onDoubleClick = (e: MouseEvent) => {
    if (reach.current === REACH.mouse) doubleClick(point(e));
  };

  // While tracing, Enter finishes and Backspace takes the last corner back.
  useEffect(() => {
    if (!trace) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, select, textarea')) return;
      if (e.key === 'Enter') finishTrace();
      if (e.key !== 'Backspace' && e.key !== 'Delete') return;
      e.preventDefault();
      e.stopImmediatePropagation(); // not also "delete the selection"
      undoCorner();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const cursor = () => {
    if (mapPick || tool !== 'select') return 'crosshair';
    if (turning || photoDrag) return 'grabbing';
    if (hover && turn && near(turn.knob, hover, 11)) return 'grab';
    const h = hover && handleAt(hover);
    if (h) return h.mid ? 'copy' : 'move';
    return step === 'yard' && !site.boundary ? 'grab' : 'default';
  };

  return {
    draft, trace, hover, photoDrag, turning, finishTrace, undoCorner,
    busy: !!draft || !!trace || !!gesture.current,
    cursor: cursor(),
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onDoubleClick, onPointerLeave: () => setHover(null) },
  };
}
