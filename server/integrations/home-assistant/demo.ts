// A pretend Home Assistant for when none is connected: eight soil probes that dry out and four valves that
// wet them, so the Water page can be tried before anything is wired up.
import type { HistoryPoint } from './client.ts';
import type { HaEntity } from './entity.ts';

const HOUR = 3_600_000;

// #1–#4 are the ones the sample beds water by, #5–#8 are free to put in any planting. #7 has gone quiet and
// #8 is offline, to show how that looks.
const PROBES = [...[1, 2, 3, 4].map((n) => `sensor.demo_bed_${n}_soil_moisture`), ...[5, 6, 7, 8].map((n) => `sensor.demo_soil_sensor_${n}_moisture`)];
const VALVES = [1, 2, 3, 4].map((n) => `switch.demo_bed_${n}_valve`);

const isDemoId = (id: string) => PROBES.includes(id) || VALVES.includes(id) || id.startsWith('sensor.demo') || id.startsWith('switch.demo');

interface Simulated {
  value: number;
  on: boolean;
  updated: number;
}

export function createDemo(now: () => number) {
  const things = new Map<string, Simulated>();
  const histories = new Map<string, HistoryPoint[]>();

  // A week of slow drying with one watering.
  for (const id of PROBES) {
    const points: HistoryPoint[] = [];
    let v = 50;
    for (let h = 168; h >= 0; h--) {
      v = h === 80 ? 54 : Math.max(10, v - 0.12 - Math.random() * 0.08);
      points.push({ t: now() - h * HOUR, v });
    }
    histories.set(id, points);
    things.set(id, { value: v, on: false, updated: now() });
  }

  function look(id: string): Simulated {
    let s = things.get(id);
    if (!s) things.set(id, (s = { value: id.startsWith('sensor.') ? 38 + Math.random() * 6 : 0, on: false, updated: now() }));
    const t = now();
    if (id.startsWith('sensor.')) {
      const hours = (t - s.updated) / HOUR;
      const watering = things.get(id.replace('sensor.', 'switch.').replace('_soil_moisture', '_valve'))?.on;
      s.value = watering ? Math.min(58, s.value + hours * 90) : Math.max(8, s.value - hours * 0.35);
      const history = histories.get(id) ?? [];
      if (!history.length || t - history[history.length - 1].t > 600_000) history.push({ t, v: s.value });
      histories.set(id, history.slice(-2000));
    }
    s.updated = t;
    return s;
  }

  function entity(id: string): HaEntity {
    const s = look(id);
    const n = PROBES.indexOf(id) + 1;
    const name = n ? `Soil Sensor #${n}` : id.split('.')[1].replace(/_/g, ' ');
    const at = (hoursAgo: number) => new Date(now() - hoursAgo * HOUR).toISOString();
    if (!id.startsWith('sensor.')) return { entity_id: id, state: s.on ? 'on' : 'off', attributes: { friendly_name: name }, last_changed: at(0), last_reported: at(0) };
    if (n === 8) return { entity_id: id, state: 'unavailable', attributes: { device_class: 'moisture', friendly_name: name }, last_changed: at(9), last_reported: at(9) };
    const age = n === 7 ? 8 : 0;
    return { entity_id: id, state: s.value.toFixed(1), attributes: { unit_of_measurement: '%', device_class: 'moisture', friendly_name: name }, last_changed: at(age), last_reported: at(age) };
  }

  return {
    states: (): HaEntity[] => [...PROBES, ...VALVES].map(entity),
    state: (id: string): HaEntity | null => (isDemoId(id) ? entity(id) : null),
    setSwitch(id: string, on: boolean) {
      look(id).on = on;
    },
    history(id: string, sinceMs: number): HistoryPoint[] {
      if (isDemoId(id)) look(id);
      return (histories.get(id) ?? []).filter((p) => p.t >= sinceMs);
    },
  };
}
