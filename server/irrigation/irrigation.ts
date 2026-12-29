// Watering. One promise above all others: a valve that opens will close.
//
// Before a valve opens, its name goes to disk as one that must be closed. Once it is open, a run with an end
// time takes over. Whatever happens next (Home Assistant drops out, this process dies, the power fails), the
// file says what to close, and closing is tried until it works.
import { decideWatering } from '../../src/core/water/autowater.ts';
import { evaluateBed } from '../../src/core/water/balance.ts';
import { agoWords, checkReading } from '../../src/core/water/sensors.ts';
import { depthForMinutes } from '../../src/core/water/soilwater.ts';
import { isValveEntity, runMinutes } from '../../src/core/water/valves.ts';
import type { Bed, Garden, IrrigationEvent } from '../../src/core/model/types.ts';
import { mmToIn, uid } from '../../src/core/shared/util.ts';
import type { Clock } from '../clock.ts';
import { badGateway, badRequest, messageOf } from '../http/errors.ts';
import type { HomeAssistant } from '../integrations/home-assistant/index.ts';
import type { Weather } from '../integrations/weather.ts';
import type { JsonFiles } from '../storage/files.ts';

export type Source = 'manual' | 'auto';

export interface ActiveRun {
  bedId: string;
  entity: string;
  start: string;
  endsAt: string;
  minutes: number;
  source: Source;
}

export interface Decision {
  bedId: string;
  at: string;
  action: 'watered' | 'skipped' | 'not-needed' | 'error';
  message: string;
}

interface State {
  events: IrrigationEvent[];
  active: ActiveRun[];
  decisions: Record<string, Decision>;
  lastAutoDate: Record<string, string>;
  /** Valves that may be open without a run: closed as soon as Home Assistant answers. */
  mustClose: string[];
}

const FILE = 'irrigation.json';
const MINUTE = 60_000;
const SHUTOFF_EVERY = 15_000;
const AUTO_EVERY = 5 * MINUTE;
const SHUTDOWN_GRACE = 5_000;
/** How much of the log is kept on disk, and how much of it the page gets. */
const KEEP_EVENTS = 5_000;
const SHOW_EVENTS = 500;

export interface IrrigationDeps {
  garden: () => Garden;
  ha: Pick<HomeAssistant, 'read' | 'setValve'>;
  weather: Pick<Weather, 'forecast'>;
  files: JsonFiles;
  clock: Clock;
}

export type Irrigation = Awaited<ReturnType<typeof createIrrigation>>;

export async function createIrrigation({ garden, ha, weather, files, clock }: IrrigationDeps) {
  const empty: State = { events: [], active: [], decisions: {}, lastAutoDate: {}, mustClose: [] };
  const state: State = { ...empty, ...(await files.read<Partial<State>>(FILE, {}, { critical: true })) };
  /** Beds and valves being opened right now, so a second start can't slip in while Home Assistant answers. */
  const starting = new Set<string>();
  /** Runs whose valve is being closed right now. */
  const closing = new Map<ActiveRun, Promise<boolean>>();
  const timers: (() => void)[] = [];

  const save = () => files.write(FILE, state);
  const iso = (ms: number) => new Date(ms).toISOString();
  const findBed = (id: string): Bed => {
    const bed = garden().beds.find((b) => b.id === id);
    if (!bed) throw badRequest('Unknown bed');
    return bed;
  };

  function log(event: Omit<IrrigationEvent, 'id' | 'depthMm'>) {
    const bed = garden().beds.find((b) => b.id === event.bedId);
    state.events.push({ id: uid('irr'), ...event, depthMm: bed ? depthForMinutes(bed, event.minutes) : 0 });
    state.events = state.events.slice(-KEEP_EVENTS);
  }

  /**
   * Close the valve and log the run. False when the valve couldn't be closed: the run stays active and the
   * shut-off loop tries again. Calls for the same run share one close, so it is logged once.
   */
  function finish(run: ActiveRun, endMs: number, note?: string): Promise<boolean> {
    const pending = closing.get(run);
    if (pending) return pending;
    const close = async () => {
      try {
        await ha.setValve(run.entity, false);
      } catch (e) {
        console.error(`Failed to close ${run.entity}: ${messageOf(e)} — will retry`);
        return false;
      }
      state.active = state.active.filter((r) => r !== run);
      const minutes = Math.max(0, (endMs - Date.parse(run.start)) / MINUTE);
      log({ bedId: run.bedId, start: run.start, minutes: Math.round(minutes * 10) / 10, source: run.source, note });
      await save();
      return true;
    };
    const p = close().finally(() => closing.delete(run));
    closing.set(run, p);
    return p;
  }

  /** Close every run that is over, and every valve that may have been left open. */
  async function enforceShutoff() {
    const now = clock.now();
    for (const run of state.active.filter((r) => Date.parse(r.endsAt) <= now)) await finish(run, Date.parse(run.endsAt));
    for (const entity of state.mustClose.filter((e) => !starting.has(e))) await closeStray(entity);
  }

  async function closeStray(entity: string): Promise<boolean> {
    try {
      await ha.setValve(entity, false);
    } catch {
      return false;
    }
    state.mustClose = state.mustClose.filter((e) => e !== entity);
    await save();
    return true;
  }

  async function start(bedId: string, minutes: number, source: Source = 'manual'): Promise<ActiveRun> {
    // Everything that can be wrong is checked before the valve opens.
    if (!Number.isFinite(minutes) || minutes <= 0) throw badRequest('Minutes must be a positive number');
    const bed = findBed(bedId);
    const entity = bed.irrigation.valveEntity;
    if (!entity) throw badRequest('No valve entity configured for this bed');
    if (!isValveEntity(entity)) throw badRequest(`${entity} isn’t a valve: use a switch.*, valve.* or input_boolean.* entity`);
    if (starting.has(bedId) || state.active.some((r) => r.bedId === bedId)) throw badRequest('Already watering');
    // Two beds on one valve: the first run to end would close it under the other.
    if (starting.has(entity) || state.active.some((r) => r.entity === entity)) throw badRequest('That valve is already open for another bed');

    const mins = runMinutes(minutes, source, bed.irrigation);
    starting.add(bedId).add(entity);
    try {
      if (!state.mustClose.includes(entity)) state.mustClose.push(entity);
      await save();
      try {
        await ha.setValve(entity, true);
      } catch (e) {
        // It may or may not have opened: shut it before reporting the failure, or keep trying.
        await closeStray(entity);
        throw e;
      }
      const now = clock.now();
      const run: ActiveRun = { bedId, entity, start: iso(now), endsAt: iso(now + mins * MINUTE), minutes: mins, source };
      state.active.push(run);
      state.mustClose = state.mustClose.filter((e) => e !== entity); // the run closes it now
      timers.push(clock.after(mins * MINUTE + 500, enforceShutoff));
      await save();
      return run;
    } finally {
      starting.delete(bedId);
      starting.delete(entity);
    }
  }

  async function stop(bedId: string) {
    const run = state.active.find((r) => r.bedId === bedId);
    if (!run || (await finish(run, clock.now(), 'stopped early'))) return;
    // From now on the shut-off loop keeps trying, and the caller hears about it.
    run.endsAt = iso(clock.now());
    await save();
    throw badGateway(`Couldn't close ${run.entity}. Retrying every 15 seconds — check the valve in Home Assistant.`);
  }

  async function logByHand(bedId: string, minutes: number, note?: unknown) {
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60) throw badRequest('Minutes must be between 0 and 1440');
    findBed(bedId);
    const text = typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : 'logged by hand';
    log({ bedId, start: iso(clock.now()), minutes, source: 'manual', note: text });
    await save();
  }

  /** What the bed needs, from its own probe when that is fresh, else from the water model. */
  async function evaluate(bed: Bed) {
    const { lat, lon } = garden().site;
    const wx = await weather.forecast(lat, lon);
    // A probe that stopped reporting keeps its last value in Home Assistant: past the limit, the model decides.
    const { value: reading, stale } = checkReading(await ha.read(bed.irrigation.moistureEntity), clock.now());
    return { ...evaluateBed(bed, wx, state.events, reading), reading, stale, weather: wx };
  }

  /** One pass of automatic watering. */
  async function autoTick() {
    for (const bed of garden().beds) {
      if (bed.irrigation.mode !== 'auto' || !bed.irrigation.valveEntity || state.active.some((r) => r.bedId === bed.id)) continue;
      await autoWater(bed);
    }
  }

  async function autoWater(bed: Bed) {
    const decide = (action: Decision['action'], message: string) => void (state.decisions[bed.id] = { bedId: bed.id, at: iso(clock.now()), action, message });
    let ev: Awaited<ReturnType<typeof evaluate>>;
    try {
      ev = await evaluate(bed);
    } catch (e) {
      decide('error', messageOf(e));
      return;
    }
    const plan = decideWatering({ irrigation: bed.irrigation, rec: ev.rec, weather: ev.weather, nowMs: clock.now(), lastDecided: state.lastAutoDate[bed.id] });
    if (plan.action === 'wait') return;
    const fallback = ev.stale ? ` · soil sensor is stale (last reported ${agoWords(ev.stale.hours)} ago), so the water model was used` : '';
    if (plan.action === 'water') {
      try {
        const run = await start(bed.id, plan.minutes, 'auto');
        decide('watered', `Watering ${run.minutes.toFixed(0)} min (${mmToIn(ev.rec.depthMm).toFixed(2)}" needed). ${ev.rec.message}${fallback}`);
      } catch (e) {
        // Not a decision: tried again on the next pass while the window is open.
        decide('error', messageOf(e) + fallback);
        return save();
      }
    } else decide(plan.action, plan.message + fallback);
    state.lastAutoDate[bed.id] = ev.weather.today;
    await save();
  }

  return {
    state: () => ({ events: state.events.slice(-SHOW_EVENTS), active: state.active, decisions: state.decisions }),
    start,
    stop,
    logByHand,
    evaluate,
    autoTick,

    /** Close what an earlier process left open, then keep watch. */
    async open() {
      await enforceShutoff();
      timers.push(clock.every(SHUTOFF_EVERY, enforceShutoff), clock.every(AUTO_EVERY, autoTick), clock.after(10_000, autoTick));
    },

    /** Stop watching, and close every valve first: nobody is left to do it later. */
    async close() {
      for (const cancel of timers) cancel();
      const now = clock.now();
      const all = Promise.all([...state.active.map((r) => finish(r, now, 'Jardin was stopped')), ...state.mustClose.map(closeStray)]);
      await Promise.race([all, new Promise((r) => setTimeout(r, SHUTDOWN_GRACE).unref())]);
    },
  };
}
