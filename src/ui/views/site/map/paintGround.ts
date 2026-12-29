// The bottom of the map: the photo or a plain ground, the gardener's own plan, the sun and the lot line.
import type { Pt, SetupStepId, Site } from '../../../../core/model/types.ts';
import type { Heightfield } from '../../../../core/site/lidar.ts';
import { lotPolygon, polygonArea } from '../../../../core/site/lot.ts';
import { TILE_PX, type PlacedTile } from '../../../../core/site/tiles.ts';
import type { SunMap } from '../../../../core/sun/sunmap.ts';
import { cssVar } from '../../../sunColors.ts';
import type { SunStyle } from '../useSiteEditor.ts';
import { heatColor, pixels, type Rgba } from './heat.ts';
import { INK, type Pen } from './pen.ts';

export type SunPaint = { kind: SunStyle; map: SunMap } | { kind: 'now'; cols: number; rows: number; cellFt: number; trans: Float32Array; sunUp: boolean };

type Segments = [number, number, number, number][];

export interface GroundPaint {
  site: Site;
  step: SetupStepId;
  tiles: PlacedTile[];
  tileImage: (url: string) => HTMLImageElement | null;
  plan: HTMLImageElement | null;
  scan: { picture: HTMLCanvasElement; hf: Heightfield } | null;
  sun: SunPaint | null;
  /** The lines around 6 hours and 4 hours of sun. */
  contours: { six: Segments; four: Segments } | null;
  /** The part of the map in view, feet. */
  bounds: { x0: number; y0: number; x1: number; y1: number };
  tracing: boolean;
}

export function paintPhoto(ctx: CanvasRenderingContext2D, { tiles, tileImage }: Pick<GroundPaint, 'tiles' | 'tileImage'>) {
  ctx.imageSmoothingEnabled = true;
  for (const t of tiles) {
    const image = tileImage(t.url);
    if (!image) continue;
    ctx.save();
    ctx.transform(...t.m);
    // A shade over full size, so no seams show between tiles.
    ctx.drawImage(image, 0, 0, TILE_PX + 0.6, TILE_PX + 0.6);
    ctx.restore();
  }
}

function paintGrid({ ctx, px }: Pen, { site: { widthFt, depthFt } }: GroundPaint) {
  ctx.fillStyle = cssVar('--map-ground');
  ctx.fillRect(0, 0, widthFt, depthFt);
  ctx.strokeStyle = cssVar('--map-grid');
  ctx.lineWidth = px;
  ctx.beginPath();
  for (let x = 10; x < widthFt; x += 10) { ctx.moveTo(x, 0); ctx.lineTo(x, depthFt); }
  for (let y = 10; y < depthFt; y += 10) { ctx.moveTo(0, y); ctx.lineTo(widthFt, y); }
  ctx.stroke();
}

function paintPlan({ ctx }: Pen, u: NonNullable<Site['underlay']>, image: HTMLImageElement) {
  const height = (u.widthFt * image.naturalHeight) / image.naturalWidth;
  ctx.save();
  ctx.globalAlpha = u.opacity;
  // Turned about its centre, so the scale and offset fields keep meaning the same thing.
  ctx.translate(u.x + u.widthFt / 2, u.y + height / 2);
  if (u.rotDeg) ctx.rotate((u.rotDeg * Math.PI) / 180);
  ctx.drawImage(image, -u.widthFt / 2, -height / 2, u.widthFt, height);
  ctx.restore();
}

/** Hours of sun as a heatmap, or as darkness in proportion to the hours missing (8 h and up stays clear). */
export function sunPicture(sun: SunPaint): { image: HTMLCanvasElement; width: number; height: number } {
  const shadow = (alpha: number): Rgba => [...INK.shade, Math.round(alpha * 255)];
  if (sun.kind === 'now')
    return { image: pixels(sun.cols, sun.rows, (i) => shadow(sun.sunUp ? (1 - sun.trans[i]) * 0.62 : 0.6)), width: sun.cols * sun.cellFt, height: sun.rows * sun.cellFt };
  const { cols, rows, cellFt, sunHours, blocked } = sun.map;
  const color = (i: number): Rgba | null => {
    if (blocked[i]) return null;
    return sun.kind === 'heat' ? [...heatColor(sunHours[i]), 200] : shadow(Math.pow(1 - Math.min(1, sunHours[i] / 8), 0.7) * 0.82);
  };
  return { image: pixels(cols, rows, color), width: cols * cellFt, height: rows * cellFt };
}

function paintSun(pen: Pen, { site, sun, contours }: GroundPaint, lot: Pt[]) {
  const { ctx } = pen;
  ctx.save();
  if (site.boundary) {
    pen.path(lot);
    ctx.clip();
  }
  if (sun) {
    const { image, width, height } = sunPicture(sun);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(image, 0, 0, width, height);
  }
  if (contours)
    for (const { lines, dash, width } of [{ lines: contours.four, dash: [5, 4], width: 1.4 }, { lines: contours.six, dash: [], width: 2 }]) {
      ctx.beginPath();
      for (const [a, b, c, d] of lines) { ctx.moveTo(a, b); ctx.lineTo(c, d); }
      pen.outline(sun?.kind === 'heat' ? '#ffffff' : INK.sun, width, dash);
    }
  ctx.restore();
}

export function paintGround(pen: Pen, paint: GroundPaint) {
  const { ctx, px, photo } = pen;
  const { site, step, plan, scan, bounds: b } = paint;
  const lot = lotPolygon(site);
  if (photo) paintPhoto(ctx, paint);
  else paintGrid(pen, paint);
  if (scan) {
    const { hf, picture } = scan;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(picture, hf.x0, hf.y0, hf.cols * hf.cell, hf.rows * hf.cell);
  }
  if (site.underlay && plan) paintPlan(pen, site.underlay, plan);

  // Everything outside the lot is dimmed, so the yard stands out.
  ctx.beginPath();
  ctx.rect(b.x0 - 5, b.y0 - 5, b.x1 - b.x0 + 10, b.y1 - b.y0 + 10);
  lot.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = photo ? `rgba(0, 0, 0, ${step === 'yard' ? 0.3 : 0.45})` : cssVar('--surface-2');
  ctx.fill('evenodd');
  paintSun(pen, paint, lot);

  const outlining = step === 'yard';
  pen.path(lot);
  pen.outline(pen.ink(INK.lot, '--text-muted'), outlining ? 3 : 1.8, outlining ? [] : [8, 5]);
  if (outlining && !paint.tracing) {
    const size = site.boundary ? `${Math.round(polygonArea(lot)).toLocaleString()} sq ft` : `${site.widthFt} × ${site.depthFt} ft`;
    pen.label(`Your lot · ${size}`, site.widthFt / 2, Math.min(...lot.map((p) => p[1])) - 12 * px, { size: 13 });
  }
}
