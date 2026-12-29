// What the parts of the Beds page share.
import type { Bed, BedPlanting, Garden } from '../../../core/model/types.ts';
import { type PlantType } from '../../../core/crops/plants.ts';

export type Brush = { kind: 'plant'; plant: PlantType } | { kind: 'erase' } | null;

export type Sel = { col: number; row: number; plantingId?: string } | null;

/** show: a date the grid can jump to; undo: offer to undo the change the toast reports. */
export type Toast = { tone: 'good' | 'warning' | 'critical'; text: string; show?: Date; undo?: boolean };

/** The press-and-hold menu: the square pressed, the planting it's for, and where the square is on screen. */
export type MenuAt = { col: number; row: number; plantingId: string; rect: { left: number; top: number; right: number; bottom: number }; el: HTMLElement | null };

/** A garden edit that applies `fn` to one bed — the very same garden object back when nothing changed. */
export const withBed = (id: string, fn: (b: Bed) => Bed) => (g: Garden): Garden => {
  let changed = false;
  const beds = g.beds.map((b) => {
    if (b.id !== id) return b;
    const nb = fn(b);
    if (nb !== b) changed = true;
    return nb;
  });
  return changed ? { ...g, beds } : g;
};

export const DAY = 86400000;

/** The first of each month after `start` and before `end`. */
export function monthStarts(start: Date, end: Date): Date[] {
  const months: Date[] = [];
  for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d);
  return months;
}

export const sqName = (c: number, r: number) => `${String.fromCharCode(65 + c)}${r + 1}`;

/** The planting with its note set, or with the field removed when the note is cleared. */
export const withNote = (p: BedPlanting, note: string | undefined): BedPlanting => {
  const { note: _old, ...rest } = p;
  return note ? { ...rest, note } : rest;
};
