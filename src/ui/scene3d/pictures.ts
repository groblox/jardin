// The flat pictures laid over the ground in 3D: the photo or plain grass, and the sun or shade on top.
import type { Site } from '../../core/model/types.ts';
import { paintPhoto, sunPicture, type GroundPaint, type SunPaint } from '../views/site/map/paintGround.ts';

const MAX_PX = 2048;
const GRASS = '#a9b98a';
const LINES = 'rgba(60, 80, 40, 0.14)';

function lotCanvas({ widthFt, depthFt }: Site, pxPerFt: number) {
  const k = Math.min(pxPerFt, MAX_PX / Math.max(widthFt, depthFt));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(widthFt * k);
  canvas.height = Math.round(depthFt * k);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(k, k);
  return { canvas, ctx };
}

/** Grass with a line every ten feet; the aerial photo over it, as far as it has loaded. */
export function groundPicture(site: Site, photo: Pick<GroundPaint, 'tiles' | 'tileImage'> | null): HTMLCanvasElement {
  const { canvas, ctx } = lotCanvas(site, 16);
  ctx.fillStyle = GRASS;
  ctx.fillRect(0, 0, site.widthFt, site.depthFt);
  ctx.strokeStyle = LINES;
  ctx.lineWidth = 0.15;
  ctx.beginPath();
  for (let x = 10; x < site.widthFt; x += 10) { ctx.moveTo(x, 0); ctx.lineTo(x, site.depthFt); }
  for (let y = 10; y < site.depthFt; y += 10) { ctx.moveTo(0, y); ctx.lineTo(site.widthFt, y); }
  ctx.stroke();
  if (photo) paintPhoto(ctx, photo);
  return canvas;
}

export function shadePicture(site: Site, sun: SunPaint): HTMLCanvasElement {
  const { canvas, ctx } = lotCanvas(site, 6);
  const { image, width, height } = sunPicture(sun);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(image, 0, 0, width, height);
  return canvas;
}
