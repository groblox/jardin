// What stands on the site: trees, buildings, fences and beds, with names that keep out of each other's way.
import type { Bed, Obstacle, Pt, SetupStepId, Site } from '../../../../core/model/types.ts';
import { bedBounds, bedCorners } from '../../../../core/site/bedgeo.ts';
import type { ThingRef } from '../../../../core/site/edit.ts';
import { placeLabels, type LabelRequest } from '../../../../core/site/labels.ts';
import { inLot } from '../../../../core/site/lot.ts';
import { obstacleCentre } from '../../../../core/site/survey.ts';
import { INK, type Pen, type TextStyle } from './pen.ts';

/** The selected bed's turn handle: a knob sticking out of the side that is the top of its Beds grid. */
export interface TurnHandle {
  bed: Bed;
  base: Pt;
  knob: Pt;
}

export interface ThingsPaint {
  site: Site;
  beds: Bed[];
  step: SetupStepId;
  selected: ThingRef | null;
  focusId: string | null;
  turn: TurnHandle | null;
  turning: boolean;
  bounds: { x0: number; y0: number; x1: number; y1: number };
}

type NameRequest = LabelRequest<{ text: string; style: TextStyle }>;

/** The obstacle's outline, as a path ready to fill and stroke. */
export function tracePath(pen: Pen, o: Obstacle) {
  if (o.kind === 'building') pen.path(o.points);
  else if (o.kind === 'tree') pen.circle(o.x, o.y, o.canopyRadiusFt);
  else pen.path([[o.x1, o.y1], [o.x2, o.y2]], false);
}

function paintObstacle(pen: Pen, o: Obstacle, selected: boolean) {
  const dash = o.review ? [6, 4] : [];
  tracePath(pen, o);
  if (o.kind === 'building') {
    pen.fill(pen.ink(INK.buildingFill, '--building'));
    pen.outline(selected ? INK.sel : pen.ink(INK.building, '--obstacle-line'), selected ? 3 : 1.8, dash);
  } else if (o.kind === 'tree') {
    pen.fill(o.deciduous ? pen.ink(INK.treeFillD, '--tree-deciduous') : pen.ink(INK.treeFillE, '--tree-evergreen'));
    pen.outline(selected ? INK.sel : pen.ink(INK.tree, '--obstacle-line'), selected ? 3 : 1.6, dash);
    pen.circle(o.x, o.y, Math.max(0.7, 2.2 * pen.px));
    pen.fill(pen.ink('#ffffff', '--trunk'));
  } else pen.outline(selected ? INK.sel : pen.ink(INK.fence, '--fence'), selected ? 4.5 : 3, o.transmittance > 0 ? [4, 3] : []);
}

/** Below a tree, else above it, else on it; in the middle of a building; just off a fence. */
function nameSpots(o: Obstacle, px: number): Pt[] {
  const [cx, cy] = obstacleCentre(o);
  if (o.kind === 'tree') return [[o.x, o.y + o.canopyRadiusFt + 9 * px], [o.x, o.y - o.canopyRadiusFt - 9 * px], [o.x, o.y]];
  if (o.kind === 'building') return [[cx, cy], [cx, cy - 14 * px], [cx, cy + 14 * px]];
  return [[cx, cy - 9 * px], [cx, cy + 9 * px]];
}

export function paintThings(pen: Pen, { site, beds, step, selected, focusId, turn, turning, bounds }: ThingsPaint) {
  const { ctx, px } = pen;
  const names: NameRequest[] = [];
  const name = (text: string, spots: Pt[], priority: number, required: boolean, style: TextStyle) =>
    names.push({ item: { text, style }, w: pen.textWidth(text, style) + 4 * px, h: (style.size ?? 12) * 1.35 * px, spots, priority, required });
  // While the lot is being outlined, everything else steps back and goes unnamed.
  const faded = step === 'yard';
  const checking = step === 'trees' || step === 'heights';
  ctx.globalAlpha = faded ? 0.45 : 1;

  for (const o of site.obstacles) {
    const isSelected = selected?.id === o.id || focusId === o.id;
    paintObstacle(pen, o, isSelected);
    if (faded || (px > 1 / 2.2 && !isSelected)) continue;
    const offLot = !inLot(site, ...obstacleCentre(o));
    const text = offLot && !isSelected ? `${o.heightFt} ft` : `${o.name} · ${o.heightFt} ft`;
    const check = checking && !!o.review;
    // The selection always shows; the rest give way to bed names, off-lot ones first.
    name(check ? `${text} ?` : text, nameSpots(o, px), isSelected ? 3 : offLot ? 0 : 1, isSelected, { size: offLot ? 10.5 : 12, color: check ? INK.check : undefined, weight: offLot ? 500 : 600 });
  }

  for (const b of beds) {
    const isSelected = selected?.id === b.id;
    pen.path(bedCorners(b));
    pen.fill(pen.ink(INK.bedFill, '--bed-fill'));
    pen.outline(isSelected ? INK.sel : pen.ink(INK.bed, '--bed-line'), isSelected ? 3 : 2);
    if (faded || turn?.bed.id === b.id) continue;
    const { x0, x1, y0, y1 } = bedBounds(b);
    const mid = (x0 + x1) / 2;
    // Above the bed, else below it, else on it: beds side by side would otherwise print over each other.
    name(b.name, [[mid, y0 - 9 * px], [mid, y1 + 9 * px], [mid, (y0 + y1) / 2]], isSelected ? 3 : 2, true, { size: 12 });
  }
  ctx.globalAlpha = 1;
  for (const l of placeLabels(names, bounds, 3 * px)) pen.label(l.item.text, l.x, l.y, l.item.style);
  if (turn) paintTurnHandle(pen, turn, turning);
}

function paintTurnHandle(pen: Pen, { bed, base, knob }: TurnHandle, turning: boolean) {
  const { ctx, px } = pen;
  pen.path([base, knob], false);
  pen.outline(INK.sel, 2);
  pen.dot(...knob, 7, turning ? INK.sel : '#ffffff', pen.photo ? '#000000' : INK.sel, 2);
  // A turning arrow in the knob.
  ctx.beginPath();
  ctx.arc(...knob, 3.6 * px, -Math.PI * 0.9, Math.PI * 0.55);
  pen.stroke('#000000', 1.4);
  // The name (and angle) just beyond the knob, clear of it whichever way the handle points.
  const rot = bed.rotDeg ?? 0;
  const text = turning || rot ? `${bed.name} · ${Number.isInteger(rot) ? rot : rot.toFixed(1)}°` : bed.name;
  const style = { size: 12, weight: turning ? 700 : 600 };
  const length = Math.hypot(knob[0] - base[0], knob[1] - base[1]) || 1;
  const dx = (knob[0] - base[0]) / length;
  const dy = (knob[1] - base[1]) / length;
  const off = 11 * px + (Math.abs(dx) * pen.textWidth(text, style)) / 2 + Math.abs(dy) * 7 * px;
  pen.label(text, knob[0] + dx * off, knob[1] + dy * off, style);
}

