// Colours for hours of sun and for the laser scan's heights.
import type { Heightfield } from '../../../../core/site/lidar.ts';

/**
 * Sun-hours heatmap: one amber hue from dark (shade) to bright (full sun), saturating at 10 h.
 * Dark-to-light because it sits on a dark aerial photo, and shade-is-dark / sun-is-bright reads at a glance.
 */
const HEAT_MAX_H = 10;
const HEAT_STOPS: [number, number, number][] = [[43, 29, 10], [107, 67, 16], [176, 106, 18], [233, 162, 59], [255, 224, 138]];
export function heatColor(hours: number): [number, number, number] {
  const f = (Math.max(0, Math.min(1, hours / HEAT_MAX_H))) * (HEAT_STOPS.length - 1);
  const i = Math.min(HEAT_STOPS.length - 2, Math.floor(f));
  const u = f - i;
  return [0, 1, 2].map((k) => Math.round(HEAT_STOPS[i][k] + (HEAT_STOPS[i + 1][k] - HEAT_STOPS[i][k]) * u)) as [number, number, number];
}
export const HEAT_CSS = `linear-gradient(90deg, ${HEAT_STOPS.map((c, i) => `rgb(${c.join(',')}) ${(i / (HEAT_STOPS.length - 1)) * 100}%`).join(', ')})`;

/** Scan height colours: low = cyan, 30 ft = green, 60 ft = yellow, 100 ft+ = orange-red. */
const SCAN_STOPS: [number, [number, number, number]][] = [[0, [120, 220, 255]], [30, [80, 230, 120]], [60, [250, 220, 60]], [100, [255, 90, 60]]];
export function scanColor(ft: number): [number, number, number] {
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

/** The scan's heights as a picture, one pixel per cell. */
export function scanPicture(hf: Heightfield): HTMLCanvasElement {
  return pixels(hf.cols, hf.rows, (i) => {
    const ft = hf.top[i];
    if (ft < 3) return null;
    return hf.solid[i] ? [255, 255, 255, 150] : [...scanColor(ft), 185];
  });
}

export type Rgba = readonly [number, number, number, number];

/** A small picture with one pixel per map cell; null leaves a cell clear. */
export function pixels(cols: number, rows: number, color: (i: number) => Rgba | null): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(cols, rows);
  for (let i = 0; i < cols * rows; i++) {
    const c = color(i);
    if (c) image.data.set(c, i * 4);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
