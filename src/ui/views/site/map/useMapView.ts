// Which part of the site the map shows: fitted to the lot until someone pans or zooms.
import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { Obstacle, SetupStepId, Site } from '../../../../core/model/types.ts';
import { clamp } from '../../../../core/shared/util.ts';
import type { MapView } from './pen.ts';

/** Room kept clear for the buttons over the map, screen pixels. */
const TOP = 56;
const BOTTOM = 44;

/** How far obstacles reach beyond the lot, feet. */
function reachBeyondLot(site: Site, extra: Obstacle[]): number {
  let reach = 0;
  for (const o of [...site.obstacles, ...extra]) {
    const r = o.kind === 'tree' ? o.canopyRadiusFt : 0;
    const pts = o.kind === 'building' ? o.points : o.kind === 'tree' ? [[o.x - r, o.y - r], [o.x + r, o.y + r]] : [[o.x1, o.y1], [o.x2, o.y2]];
    for (const [x, y] of pts) reach = Math.max(reach, -x, -y, x - site.widthFt, y - site.depthFt);
  }
  return reach;
}

/** Zoom in around a screen point, which stays where it is. */
const zoomed = (v: MapView, factor: number, cx: number, cy: number): MapView => {
  const s = clamp(v.s * factor, 0.4, 80);
  const k = s / v.s;
  return { s, ox: cx - (cx - v.ox) * k, oy: cy - (cy - v.oy) * k };
};

export function useMapView(canvas: RefObject<HTMLCanvasElement | null>, pane: { w: number; h: number }, site: Site, step: SetupStepId, ghosts: Obstacle[]) {
  const [moved, setMoved] = useState<MapView | null>(null);
  // Each step frames the yard its own way.
  const [framed, setFramed] = useState(step);
  if (framed !== step) {
    setFramed(step);
    setMoved(null);
  }

  const fitted = useMemo<MapView>(() => {
    const margin = step === 'yard' ? 60 : step === 'sun' || step === 'beds' ? 14 : clamp(reachBeyondLot(site, ghosts) + 8, 12, 98);
    const w = Math.max(100, pane.w);
    const h = Math.max(100, pane.h) - TOP - BOTTOM;
    const s = Math.min((w - 24) / (site.widthFt + 2 * margin), h / (site.depthFt + 2 * margin));
    return { s, ox: w / 2 - (site.widthFt / 2) * s, oy: TOP + h / 2 - (site.depthFt / 2) * s };
  }, [pane.w, pane.h, site, step, ghosts]);
  const view = moved ?? fitted;

  // React's wheel listeners are passive, and this one has to keep the page from scrolling.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      setMoved((v) => zoomed(v ?? fitted, Math.exp(-e.deltaY * 0.0015), e.clientX - box.left, e.clientY - box.top));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [canvas, fitted]);

  return {
    view,
    bounds: useMemo(() => ({ x0: -view.ox / view.s, y0: -view.oy / view.s, x1: (pane.w - view.ox) / view.s, y1: (pane.h - view.oy) / view.s }), [view, pane.w, pane.h]),
    setView: setMoved,
    fit: () => setMoved(null),
    zoomBy: (factor: number) => setMoved(zoomed(view, factor, pane.w / 2, pane.h / 2)),
  };
}
