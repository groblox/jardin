// The rules for opening a valve.
import type { BedIrrigation, Garden } from '../model/types.ts';

/**
 * Why a bed can't be switched to Automatic (which opens a real valve from the server), or null when it
 * can: it needs the Jardin server running and a valve to open.
 */
export function autoWateringBlocker(server: boolean, irr: BedIrrigation): 'no-server' | 'no-valve' | null {
  if (!server) return 'no-server';
  if (!irr.valveEntity) return 'no-valve';
  return null;
}

/** What Automatic will do, in one sentence — mirrors `decideWatering`. */
export function autoSummary(irr: BedIrrigation): string {
  const { windowStartHour: ws, windowEndHour: we, maxMinutes, rainSkipIn } = irr;
  return `Once a day between ${ws}:00 and ${we}:00, when the root zone has dried past the refill point, the Jardin server opens ${irr.valveEntity ?? 'the valve'} for the time the model works out — at most ${+maxMinutes.toFixed(1)} min — and skips the day if ${+rainSkipIn.toFixed(2)}" or more of rain is expected today and tomorrow. It runs with this page closed.`;
}

/** The longest single run, by hand or automatic (minutes). */
export const MAX_MANUAL_MIN = 120;

/** What Jardin will open and close: nothing else that happens to have an on/off service. */
export const isValveEntity = (id: string): boolean => /^(switch|valve|input_boolean)\.[a-z0-9_]+$/i.test(id);

/** How long a run may last: what was asked for, within the bed's own limit (automatic runs) and two hours. */
export function runMinutes(minutes: number, source: 'manual' | 'auto', irrigation: Pick<BedIrrigation, 'maxMinutes'>): number {
  const own = source === 'auto' && Number.isFinite(irrigation.maxMinutes) && irrigation.maxMinutes > 0 ? irrigation.maxMinutes : MAX_MANUAL_MIN;
  return Math.min(MAX_MANUAL_MIN, own, Math.max(0.5, minutes));
}

/**
 * Why a garden can't be saved because of a valve: a bed newly pointed at something that isn't one. What an
 * older file already holds doesn't lock its owner out of saving; it just won't be opened.
 */
export function valveProblem(next: Pick<Garden, 'beds'>, current: Pick<Garden, 'beds'>): string | null {
  const before = new Map(current.beds.map((b) => [b.id, b.irrigation.valveEntity]));
  const bad = next.beds.find((b) => b.irrigation.valveEntity && !isValveEntity(b.irrigation.valveEntity) && b.irrigation.valveEntity !== before.get(b.id));
  return bad ? `${bad.name} can’t be watered by ${bad.irrigation.valveEntity}: use a switch.*, valve.* or input_boolean.* entity` : null;
}
