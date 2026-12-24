import { useEffect, useState } from 'react';
import { PLANT_BY_ID } from '../../core/crops/plants.ts';

/**
 * Pixel-art crop pictures (cut from the user's sprite sheets; source sheets in `art/`).
 * One 64 px PNG per plant id in `ui/sprites/`; plants without one (herbs, flowers, strawberry) keep their emoji.
 */
const files = import.meta.glob('../sprites/*.png', { eager: true, import: 'default' }) as Record<string, string>;
const SPRITES: Record<string, string> = {};
for (const [path, url] of Object.entries(files)) SPRITES[path.slice(path.lastIndexOf('/') + 1, -4)] = url;

export const plantSprite = (id: string | undefined): string | undefined => (id ? SPRITES[id] : undefined);

/** Crop picture sized to the surrounding font (1.3em), decorative. */
export function PlantIcon({ id, className }: { id: string | undefined; className?: string }) {
  const url = plantSprite(id);
  if (url) return <img className={`plant-sprite${className ? ` ${className}` : ''}`} src={url} alt="" aria-hidden="true" draggable={false} />;
  return <span className={className} aria-hidden="true">{id ? PLANT_BY_ID[id]?.icon : ''}</span>;
}

/** The same inside an SVG chart: picture (or emoji) at x, centred on cy; returns the width it took. */
export function PlantSvgIcon({ id, x, cy, size = 14 }: { id: string; x: number; cy: number; size?: number }) {
  const url = plantSprite(id);
  if (url) return <image href={url} x={x} y={cy - size / 2} width={size} height={size} aria-hidden="true" />;
  return <text x={x} y={cy + size * 0.35} fontSize={size * 0.85} aria-hidden="true">{PLANT_BY_ID[id]?.icon}</text>;
}

// --- The mouse cursor while a crop is picked for planting ---------------------------------------
const CURSOR_PX = 32;
const cursorCache = new Map<string, Promise<string>>();

async function drawCursor(id: string): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CURSOR_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  // A pale halo keeps the picture readable over dark soil and over the crop pictures already in the grid.
  ctx.shadowColor = 'rgba(255, 255, 255, 0.95)';
  ctx.shadowBlur = 3;
  const url = plantSprite(id);
  const draw = url
    ? await (async () => {
        const img = new Image();
        img.src = url;
        await img.decode();
        return () => ctx.drawImage(img, 3, 3, CURSOR_PX - 6, CURSOR_PX - 6);
      })()
    : () => {
        ctx.font = `${CURSOR_PX - 8}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(PLANT_BY_ID[id]?.icon ?? '🌱', CURSOR_PX / 2, CURSOR_PX / 2 + 1);
      };
  draw();
  draw(); // twice: the halo is stronger where the picture is
  // Hot spot = the middle of the picture, so the square under the picture is the one that gets the crop.
  return `url("${canvas.toDataURL('image/png')}") ${CURSOR_PX / 2} ${CURSOR_PX / 2}, crosshair`;
}

/** A CSS `cursor` value showing this crop's picture (cached), or undefined until it is ready / when none is picked. */
export function usePlantCursor(id: string | null | undefined): string | undefined {
  const [cursor, setCursor] = useState<string>();
  useEffect(() => {
    if (!id) {
      setCursor(undefined);
      return;
    }
    let live = true;
    let p = cursorCache.get(id);
    if (!p) {
      p = drawCursor(id);
      cursorCache.set(id, p);
    }
    p.then((c) => live && setCursor(c)).catch(() => {
      cursorCache.delete(id); // fall back to the plain crosshair
      if (live) setCursor(undefined);
    });
    return () => {
      live = false;
    };
  }, [id]);
  return id ? cursor : undefined;
}
