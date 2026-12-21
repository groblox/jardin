// Irrigation controller: manual runs with guaranteed shut-off, and automatic watering
// driven by the shared water-balance model + live soil moisture readings.
import type { Bed, Garden, IrrigationEvent } from '../src/core/types.ts';
import { evaluateBed, depthForMinutes, isValveEntity, MAX_MANUAL_MIN } from '../src/core/water.ts';
import { mmToIn, uid } from '../src/core/util.ts';
import { readJson, writeJson } from './store.ts';
import { readSensor, setSwitch } from './ha.ts';
import { agoWords, checkReading } from '../src/core/sensors.ts';
import { getForecast } from './weather.ts';

export interface ActiveRun {
  bedId: string;
  entity: string;
  start: string;
  endsAt: string;
  minutes: number;
  source: 'manual' | 'auto';
}

export interface Decision {
  bedId: string;
  at: string;
  action: 'watered' | 'skipped' | 'not-needed' | 'error';
  message: string;
}

interface IrrigationState {
  events: IrrigationEvent[];
  active: ActiveRun[];
  decisions: Record<string, Decision>;
  lastAutoDate: Record<string, string>;
  /** Valves that may have opened although the start failed: closed as soon as Home Assistant answers. */
  mustClose: string[];
}

const bad = (message: string) => Object.assign(new Error(message), { status: 400 });
/** Beds whose valve is being opened right now (so a second start can't slip in while HA answers). */
const starting = new Set<string>();
/** Runs whose valve is being closed right now → the close in progress. */
const closing = new Map<ActiveRun, Promise<boolean>>();
let state: IrrigationState = { events: [], active: [], decisions: {}, lastAutoDate: {}, mustClose: [] };
let getGarden: () => Garden;

const save = () => writeJson('irrigation.json', state);

export async function initIrrigation(gardenGetter: () => Garden) {
  getGarden = gardenGetter;
  state = { ...state, ...(await readJson<IrrigationState>('irrigation.json', state, { critical: true })) };
  // Anything left "on" from before a restart: close it now if overdue.
  await enforceShutoff();
  setInterval(() => enforceShutoff().catch(console.error), 15000);
  setInterval(() => autoTick().catch(console.error), 5 * 60000);
  setTimeout(() => autoTick().catch(console.error), 10000);
}

export function irrigationState() {
  return { events: state.events.slice(-500), active: state.active, decisions: state.decisions };
}

async function enforceShutoff() {
  const now = Date.now();
  const due = state.active.filter((r) => Date.parse(r.endsAt) <= now);
  for (const run of due) await finishRun(run, Date.parse(run.endsAt));
  for (const entity of [...state.mustClose]) {
    try {
      await setSwitch(entity, false);
    } catch {
      continue; // still unreachable: next pass
    }
    state.mustClose = state.mustClose.filter((e) => e !== entity);
    await save();
  }
}

/**
 * Close the valve and log the run. False when the valve couldn't be closed — the run stays active and
 * the 15-second loop retries. Concurrent calls for the same run share one close (no double logging).
 */
function finishRun(run: ActiveRun, endMs: number, note?: string): Promise<boolean> {
  const pending = closing.get(run);
  if (pending) return pending;
  const p = (async () => {
    try {
      await setSwitch(run.entity, false);
    } catch (e: any) {
      console.error(`Failed to close ${run.entity}: ${e.message} — will retry`);
      return false;
    }
    if (!state.active.includes(run)) return true;
    state.active = state.active.filter((r) => r !== run);
    const bed = getGarden().beds.find((b) => b.id === run.bedId);
    const minutes = Math.max(0, (endMs - Date.parse(run.start)) / 60000);
    state.events.push({
      id: uid('irr'),
      bedId: run.bedId,
      start: run.start,
      minutes: Math.round(minutes * 10) / 10,
      depthMm: bed ? depthForMinutes(bed, minutes) : 0,
      source: run.source,
      note,
    });
    await save();
    return true;
  })().finally(() => closing.delete(run));
  closing.set(run, p);
  return p;
}

export async function startRun(bedId: string, minutes: number, source: 'manual' | 'auto' = 'manual') {
  // Everything that can fail is checked before the valve opens.
  if (!Number.isFinite(minutes) || minutes <= 0) throw bad('Minutes must be a positive number');
  const bed = getGarden().beds.find((b) => b.id === bedId);
  if (!bed) throw bad('Unknown bed');
  const entity = bed.irrigation.valveEntity;
  if (!entity) throw bad('No valve entity configured for this bed');
  if (!isValveEntity(entity)) throw bad(`${entity} isn’t a valve: use a switch.*, valve.* or input_boolean.* entity`);
  if (starting.has(bedId) || state.active.some((r) => r.bedId === bedId)) throw bad('Already watering');
  // Two beds on one valve: the first run to end would close it under the other.
  if (starting.has(entity) || state.active.some((r) => r.entity === entity)) throw bad('That valve is already open for another bed');
  const cap = source === 'auto' ? bed.irrigation.maxMinutes : MAX_MANUAL_MIN;
  const mins = Math.min(MAX_MANUAL_MIN, Number.isFinite(cap) && cap > 0 ? cap : MAX_MANUAL_MIN, Math.max(0.5, minutes));
  starting.add(bedId);
  starting.add(entity);
  try {
    try {
      await setSwitch(entity, true);
    } catch (e) {
      // It may or may not have opened: make sure it's shut before reporting the failure, and if that
      // can't be done either, keep trying.
      await setSwitch(entity, false).catch(async () => {
        if (!state.mustClose.includes(entity)) state.mustClose.push(entity);
        await save().catch(console.error);
      });
      throw e;
    }
    const start = new Date();
    const run: ActiveRun = { bedId, entity, start: start.toISOString(), endsAt: new Date(start.getTime() + mins * 60000).toISOString(), minutes: mins, source };
    state.active.push(run);
    state.mustClose = state.mustClose.filter((e) => e !== entity); // this run closes it now
    setTimeout(() => enforceShutoff().catch(console.error), mins * 60000 + 500);
    await save();
    return run;
  } finally {
    starting.delete(bedId);
    starting.delete(entity);
  }
}

export async function stopRun(bedId: string) {
  const run = state.active.find((r) => r.bedId === bedId);
  if (!run || (await finishRun(run, Date.now(), 'stopped early'))) return;
  // Couldn't close it: from now on the 15-second shut-off loop keeps trying — and the caller hears about it.
  run.endsAt = new Date().toISOString();
  await save();
  throw Object.assign(new Error(`Couldn't close ${run.entity}. Retrying every 15 seconds — check the valve in Home Assistant.`), { status: 502 });
}

export async function logManual(bedId: string, minutes: number, note?: unknown) {
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60) throw bad('Minutes must be between 0 and 1440');
  const bed = getGarden().beds.find((b) => b.id === bedId);
  if (!bed) throw bad('Unknown bed');
  const text = typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : 'logged by hand';
  state.events.push({ id: uid('irr'), bedId, start: new Date().toISOString(), minutes, depthMm: depthForMinutes(bed, minutes), source: 'manual', note: text });
  await save();
}

export async function evaluate(bed: Bed) {
  const g = getGarden();
  const weather = await getForecast(g.site.lat, g.site.lon);
  // A probe that stopped reporting keeps its last value in HA: past the limit, the water model decides.
  const { value: reading, stale } = checkReading(await readSensor(bed.irrigation.moistureEntity), Date.now());
  return { ...evaluateBed(bed, weather, state.events, reading), reading, stale, weather };
}

/** One pass of automatic watering (runs every few minutes). */
export async function autoTick() {
  const g = getGarden();
  for (const bed of g.beds) {
    if (bed.irrigation.mode !== 'auto' || !bed.irrigation.valveEntity) continue;
    if (state.active.some((r) => r.bedId === bed.id)) continue;
    let ev: Awaited<ReturnType<typeof evaluate>>;
    try {
      ev = await evaluate(bed);
    } catch (e: any) {
      state.decisions[bed.id] = { bedId: bed.id, at: new Date().toISOString(), action: 'error', message: e.message };
      continue;
    }
    const localNow = new Date(Date.now() + ev.weather.utcOffsetSeconds * 1000);
    const hour = localNow.getUTCHours();
    const today = ev.weather.today;
    const { windowStartHour: ws, windowEndHour: we } = bed.irrigation;
    const inWindow = ws <= we ? hour >= ws && hour < we : hour >= ws || hour < we;
    if (!inWindow || state.lastAutoDate[bed.id] === today) continue;
    // A day counts as handled once a decision is made; an error (HA unreachable, valve didn't answer…)
    // is retried on the next tick while the window is still open.
    const decide = (action: Decision['action'], message: string) => {
      const fallback = ev.stale ? ` · soil sensor is stale (last reported ${agoWords(ev.stale.hours)} ago), so the water model was used` : '';
      state.decisions[bed.id] = { bedId: bed.id, at: new Date().toISOString(), action, message: message + fallback };
      if (action !== 'error') state.lastAutoDate[bed.id] = today;
    };

    const next24 = ev.weather.daily.filter((d) => d.date >= today).slice(0, 2);
    const rainIn = mmToIn(next24.reduce((s, d) => s + d.precipMm * ((d.precipProb ?? 100) / 100), 0));
    if (ev.rec.action !== 'water-now') {
      decide('not-needed', ev.rec.message);
    } else if (rainIn >= bed.irrigation.rainSkipIn) {
      decide('skipped', `Dry, but ${rainIn.toFixed(2)}" of rain expected — skipping`);
    } else if (ev.rec.minutes < 1) {
      decide('not-needed', 'Calculated runtime under a minute');
    } else {
      try {
        const run = await startRun(bed.id, ev.rec.minutes, 'auto');
        decide('watered', `Watering ${run.minutes.toFixed(0)} min (${mmToIn(ev.rec.depthMm).toFixed(2)}" needed). ${ev.rec.message}`);
      } catch (e: any) {
        decide('error', e.message);
      }
    }
    await save();
  }
}
