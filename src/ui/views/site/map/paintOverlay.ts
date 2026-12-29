// What lies on top while something is being chosen, drawn or measured.
import type { Pt, Site } from '../../../../core/model/types.ts';
import { obstacleCentre, type DraftItem } from '../../../../core/site/survey.ts';
import type { PlacementCandidate } from '../../../../core/sun/placement.ts';
import type { MapMarker, Span, Tool } from '../useSiteEditor.ts';
import { tracePath } from './paintThings.ts';
import { INK, type Pen } from './pen.ts';

export interface OverlayPaint {
  site: Site;
  tool: Tool;
  focusId: string | null;
  candidates: PlacementCandidate[];
  ghosts: DraftItem[] | null;
  markers: MapMarker[] | null;
  /** Being drawn right now. */
  draft: Span | null;
  measure: Span | null;
  inspect: { x: number; y: number } | null;
  /** Direction to the sun on the map, while it is up and the shade of one moment is showing. */
  sunAt: { dx: number; dy: number } | null;
  /** Corners traced so far, and where the pointer is. */
  trace: Pt[] | null;
  pointer: { x: number; y: number } | null;
  /** The outline whose corners can be dragged. */
  outline: Pt[] | null;
}

const BLACK = '#000000';
const WHITE = '#ffffff';

export function paintOverlay(pen: Pen, p: OverlayPaint) {
  p.candidates.forEach((c, i) => paintCandidate(pen, c, i));
  p.ghosts?.forEach((g) => paintGhost(pen, g, p.focusId));
  for (const m of p.markers ?? []) {
    pen.dot(m.x, m.y, 8, m.active ? '#22b14c' : '#1f6fd1', WHITE);
    pen.label(m.label, m.x, m.y, { size: 10, weight: 700 });
  }
  if (p.draft && p.tool !== 'measure') {
    const { x0, y0, x1, y1 } = p.draft;
    pen.path(p.tool === 'fence' ? [[x0, y0], [x1, y1]] : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], p.tool !== 'fence');
    pen.outline(INK.sel, 2, [4, 3]);
  }
  const span = (p.tool === 'measure' && p.draft) || p.measure;
  if (span) paintMeasure(pen, span);
  if (p.inspect) pen.dot(p.inspect.x, p.inspect.y, 7, INK.sun, BLACK, 2);
  if (p.sunAt) {
    const { widthFt, depthFt } = p.site;
    const away = Math.min(widthFt, depthFt) * 0.5 + 10;
    pen.dot(widthFt / 2 + p.sunAt.dx * away, depthFt / 2 + p.sunAt.dy * away, 11, INK.sun, BLACK, 2);
  }
  if (p.trace?.length) paintTrace(pen, p.trace, p.pointer);
  if (p.outline) paintHandles(pen, p.outline);
}

function paintCandidate(pen: Pen, c: PlacementCandidate, i: number) {
  const [cx, cy] = [c.x + c.widthFt / 2, c.y + c.lengthFt / 2];
  pen.ctx.beginPath();
  pen.ctx.rect(c.x, c.y, c.widthFt, c.lengthFt);
  pen.outline(INK.draft, 2.2, [5, 4]);
  pen.circle(cx, cy, 10 * pen.px);
  pen.fill('#1f6fd1');
  pen.label(String(i + 1), cx, cy, { size: 12, weight: 700 });
}

/** Something found on a public map, not added yet. */
function paintGhost(pen: Pen, { obstacle, selected }: DraftItem, focusId: string | null) {
  const focus = focusId === obstacle.id;
  pen.ctx.globalAlpha = selected ? 1 : 0.4;
  tracePath(pen, obstacle);
  pen.fill('rgba(90, 174, 255, 0.16)');
  pen.outline(INK.draft, focus ? 3.5 : 2, selected ? [6, 3] : [2, 3]);
  if (focus || (selected && pen.px < 1 / 2.2)) pen.label(`${obstacle.heightFt} ft`, ...obstacleCentre(obstacle), { size: focus ? 13 : 11 });
  pen.ctx.globalAlpha = 1;
}

function paintMeasure(pen: Pen, { x0, y0, x1, y1 }: Span) {
  pen.path([[x0, y0], [x1, y1]], false);
  pen.outline(INK.sel, 2.5);
  pen.label(`${Math.hypot(x1 - x0, y1 - y0).toFixed(1)} ft`, (x0 + x1) / 2, (y0 + y1) / 2 - 12 * pen.px, { size: 13, weight: 700 });
}

function paintTrace(pen: Pen, trace: Pt[], pointer: { x: number; y: number } | null) {
  const pts: Pt[] = pointer ? [...trace, [pointer.x, pointer.y]] : trace;
  pen.path(pts, false);
  pen.outline(INK.sel, 2.2);
  if (trace.length >= 2) {
    pen.path(pts);
    pen.fill('rgba(94, 225, 255, 0.12)');
  }
  // From three corners on, the first one closes the shape.
  trace.forEach(([x, y], i) => {
    const closes = i === 0 && trace.length >= 3;
    pen.dot(x, y, closes ? 7 : 4.5, closes ? INK.sun : WHITE, BLACK);
  });
}

/** Corners to drag, and a + in the middle of each side to add one. */
function paintHandles(pen: Pen, outline: Pt[]) {
  const { ctx, px } = pen;
  outline.forEach(([x, y], i) => {
    const [nx, ny] = outline[(i + 1) % outline.length];
    const [mx, my] = [(x + nx) / 2, (y + ny) / 2];
    pen.dot(mx, my, 4.5, 'rgba(255,255,255,0.75)', BLACK, 1.2);
    pen.path([[mx - 2.5 * px, my], [mx + 2.5 * px, my]], false);
    ctx.moveTo(mx, my - 2.5 * px);
    ctx.lineTo(mx, my + 2.5 * px);
    ctx.stroke();
  });
  for (const [x, y] of outline) {
    ctx.beginPath();
    ctx.rect(x - 5 * px, y - 5 * px, 10 * px, 10 * px);
    pen.fill(WHITE);
    pen.stroke(BLACK, 1.5);
  }
}
