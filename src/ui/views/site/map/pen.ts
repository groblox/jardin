// Drawing on the map in feet, with lines and lettering that keep their size on screen at any zoom.
import type { Pt } from '../../../../core/model/types.ts';
import { cssVar } from '../../../sunColors.ts';

/** Screen pixels = o + feet · s. */
export interface MapView {
  s: number;
  ox: number;
  oy: number;
}

/** Ink that reads on aerial photos: light strokes with a dark halo. */
export const INK = {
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
  sun: '#ffd23f',
  shade: [8, 14, 34] as const,
};

export interface TextStyle {
  size?: number;
  weight?: number;
  color?: string;
}

export type Pen = ReturnType<typeof createPen>;

export function createPen(ctx: CanvasRenderingContext2D, view: MapView, photo: boolean) {
  const px = 1 / view.s;
  const font = (style: TextStyle) => {
    ctx.font = `${style.weight ?? 600} ${(style.size ?? 12) * px}px system-ui, sans-serif`;
  };
  return {
    ctx,
    /** One screen pixel, in feet. */
    px,
    photo,
    /** `onPhoto` over the aerial photo, else the theme's colour. */
    ink: (onPhoto: string, themed: string) => (photo ? onPhoto : cssVar(themed)),

    path(pts: Pt[], close = true) {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (close) ctx.closePath();
    },
    circle(x: number, y: number, r: number) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
    },
    fill(color: string) {
      ctx.fillStyle = color;
      ctx.fill();
    },
    stroke(color: string, width: number) {
      ctx.lineWidth = width * px;
      ctx.strokeStyle = color;
      ctx.stroke();
    },
    /** A line with a halo, so it shows on anything. */
    outline(color: string, width: number, dash: readonly number[] = []) {
      ctx.setLineDash(dash.map((d) => d * px));
      ctx.lineJoin = 'round';
      this.stroke(photo ? INK.halo : 'rgba(255,255,255,0.7)', width + 2.5);
      this.stroke(color, width);
      ctx.setLineDash([]);
    },
    /** A round handle or pin, `r` screen pixels across the middle. */
    dot(x: number, y: number, r: number, fill: string, edge: string, edgeWidth = 1.5) {
      this.circle(x, y, r * px);
      this.fill(fill);
      this.stroke(edge, edgeWidth);
    },

    textWidth(text: string, style: TextStyle) {
      font(style);
      return ctx.measureText(text).width;
    },
    label(text: string, x: number, y: number, style: TextStyle = {}) {
      font(style);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.5 * px;
      ctx.strokeStyle = photo ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.9)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = style.color ?? (photo ? '#ffffff' : cssVar('--text-primary'));
      ctx.fillText(text, x, y);
    },
  };
}
