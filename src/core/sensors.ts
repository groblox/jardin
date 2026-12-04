// Linked Home Assistant climate & soil sensors: grouping raw entities into devices, and dry-soil alerts.
import type { LinkedSensor } from './types.ts';

export interface EntityLite {
  id: string;
  name: string;
  state: string;
  unit?: string;
  deviceClass?: string;
}

const KIND_RE = /^sensor\.(.+?)_(temperature|relative_humidity|humidity|soil_moisture|moisture)(_\d+)?$/;
const NAME_SUFFIX = /\s+(temperature|relative humidity|humidity|soil moisture|moisture)$/i;

type Kind = 'temperature' | 'humidity' | 'moisture';
const kindOf = (e: EntityLite): Kind | null => {
  const m = e.id.match(KIND_RE);
  const dc = e.deviceClass;
  if (dc === 'temperature' || m?.[2] === 'temperature') return 'temperature';
  if (dc === 'humidity' || m?.[2] === 'humidity' || m?.[2] === 'relative_humidity') return 'humidity';
  if (dc === 'moisture' || m?.[2] === 'soil_moisture' || m?.[2] === 'moisture') return 'moisture';
  return null;
};

/**
 * Group temperature / humidity / soil-moisture sensors into one entry per device, using the entity id
 * (e.g. sensor.grnhs_2_temperature + sensor.grnhs_2_humidity → "GrnHs 2"). Only plain `sensor.<device>_<kind>`
 * entities are grouped, so forecasts and statistics helpers (…_24h_average, …_0d) are left out.
 */
export function groupSensorEntities(entities: EntityLite[]): LinkedSensor[] {
  const groups = new Map<string, LinkedSensor>();
  for (const e of entities) {
    const m = e.id.match(KIND_RE);
    const kind = kindOf(e);
    if (!m || !kind || e.unit === undefined) continue;
    const key = m[1] + (m[3] ?? '');
    let g = groups.get(key);
    if (!g) {
      const base = e.name.replace(NAME_SUFFIX, '').trim() || m[1];
      g = { id: `sns_${key}`, name: m[3] ? `${base} (${m[3].slice(1)})` : base };
      groups.set(key, g);
    }
    if (!g[kind]) g[kind] = e.id;
  }
  return [...groups.values()];
}

export interface SensorAlert {
  sensorId: string;
  name: string;
  value: number;
  dryBelow: number;
}

/** Soil-moisture sensors reading below their alert level. */
export function drySensors(sensors: LinkedSensor[] | undefined, values: Record<string, number | null | undefined>): SensorAlert[] {
  const out: SensorAlert[] = [];
  for (const s of sensors ?? []) {
    if (!s.moisture || s.dryBelow == null) continue;
    const v = values[s.moisture];
    if (v != null && Number.isFinite(v) && v < s.dryBelow) out.push({ sensorId: s.id, name: s.name, value: v, dryBelow: s.dryBelow });
  }
  return out;
}

/** All HA entity ids a garden's linked sensors read. */
export const sensorEntityIds = (sensors: LinkedSensor[] | undefined) =>
  [...new Set((sensors ?? []).flatMap((s) => [s.moisture, s.temperature, s.humidity]).filter((x): x is string => !!x))];

// --- How fresh a reading is -------------------------------------------------------------------
// A sensor that stopped reporting shows its last value for ever in Home Assistant, and an offline
// one reads "unavailable". Neither should look like a live reading, or feed a "soil is dry" alert.

/** A reading older than this is flagged as stale (battery sensors report every hour or so). */
export const STALE_AFTER_HOURS = 6;

export interface EntityReading {
  /** The number, or null when HA says unavailable/unknown (or the state isn't numeric). */
  value: number | null;
  unit?: string;
  /** When Home Assistant last heard from the device (ISO). */
  reportedAt?: string;
  /** When the state last changed (ISO); for an unavailable sensor, about when it went quiet. */
  changedAt?: string;
}

/** A Home Assistant state as a reading. Older HA has no `last_reported`, so fall back to the update times. */
export function entityReading(e: {
  state: string;
  attributes?: { unit_of_measurement?: string };
  last_reported?: string;
  last_updated?: string;
  last_changed?: string;
}): EntityReading {
  const v = parseFloat(e.state);
  return {
    value: Number.isFinite(v) ? v : null,
    unit: e.attributes?.unit_of_measurement,
    reportedAt: e.last_reported ?? e.last_updated ?? e.last_changed,
    changedAt: e.last_changed,
  };
}

export type SensorProblem =
  | { kind: 'missing' }
  | { kind: 'unavailable'; since?: string }
  | { kind: 'stale'; since: string; hours: number };

export type StaleProblem = Extract<SensorProblem, { kind: 'stale' }>;

/** What is wrong with this entity's reading, if anything. `undefined` = HA doesn't have the entity at all. */
export function sensorProblem(r: EntityReading | undefined, nowMs: number): SensorProblem | null {
  if (!r) return { kind: 'missing' };
  if (r.value == null) return { kind: 'unavailable', since: r.changedAt ?? r.reportedAt };
  const at = Date.parse(r.reportedAt ?? '');
  if (Number.isFinite(at)) {
    const hours = (nowMs - at) / 3600000;
    if (hours >= STALE_AFTER_HOURS) return { kind: 'stale', since: r.reportedAt!, hours };
  }
  return null;
}

/** One reading made safe to act on: a stale one gives no value, and says how stale it is. */
export function checkReading(r: EntityReading | undefined, nowMs: number): { value: number | null; stale?: StaleProblem } {
  const p = sensorProblem(r, nowMs);
  return p?.kind === 'stale' ? { value: null, stale: p } : { value: r?.value ?? null };
}

/** Values safe to act on: a stale reading counts as no reading. */
export function freshValues(readings: Record<string, EntityReading>, nowMs: number): Record<string, number | null> {
  return Object.fromEntries(Object.entries(readings).map(([id, r]) => [id, checkReading(r, nowMs).value]));
}

/** The stale readings among these, under the same keys as `freshValues`. */
export function staleReadings(readings: Record<string, EntityReading>, nowMs: number): Record<string, StaleProblem> {
  return Object.fromEntries(
    Object.entries(readings).flatMap(([id, r]) => {
      const { stale } = checkReading(r, nowMs);
      return stale ? [[id, stale] as const] : [];
    }),
  );
}

/** "9 hours", "2 days": how long ago, for "last reading 9 hours ago". */
export function agoWords(hours: number): string {
  if (hours < 1) return 'under an hour';
  if (hours < 48) return `${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'}`;
  return `${Math.round(hours / 24)} days`;
}
