// Linked Home Assistant climate & soil sensors: grouping raw entities into devices, and dry-soil alerts.
import type { Garden, LinkedSensor } from '../model/types.ts';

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
 * (e.g. sensor.greenhouse_2_temperature + sensor.greenhouse_2_humidity → "Greenhouse 2"). Only plain `sensor.<device>_<kind>`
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

/** Soil-moisture sensors reading below their alert level. A linked sensor with no level set raises none. */
export function drySensors(garden: DryLevels, values: Record<string, number | null | undefined>): SensorAlert[] {
  const out: SensorAlert[] = [];
  for (const s of garden.sensors ?? []) {
    if (!s.moisture) continue;
    const dryBelow = setDryBelow(garden, s.moisture);
    const v = values[s.moisture];
    if (dryBelow != null && v != null && Number.isFinite(v) && isDry(v, dryBelow)) out.push({ sensorId: s.id, name: s.name, value: v, dryBelow });
  }
  return out;
}

// --- "Dry below" levels ------------------------------------------------------------------------
// One level per soil-moisture entity, whether it is read by a planting, a linked sensor or both.

/** Default "dry below" level (percent) for a probe on a planting when none is set. */
export const DEFAULT_PROBE_DRY_BELOW = 30;

type DryLevels = Pick<Garden, 'sensors' | 'probeDryBelow'>;

/** A usable level: a whole percentage from 0 (alerts off) to 100, or undefined for anything that isn't a number. */
export const cleanDryBelow = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : undefined;

/** The level someone set for this entity (0 = off): the probe's own, else a linked sensor's. Undefined when unset. */
export function setDryBelow(garden: DryLevels, entityId: string): number | undefined {
  const own = cleanDryBelow(garden.probeDryBelow?.[entityId]);
  if (own != null) return own;
  return cleanDryBelow(garden.sensors?.find((s) => s.moisture === entityId && cleanDryBelow(s.dryBelow) != null)?.dryBelow);
}

/** The level in force for a probe: the one set, else 30%. 0 means no alerts. */
export const probeDryBelow = (garden: DryLevels, entityId: string): number => setDryBelow(garden, entityId) ?? DEFAULT_PROBE_DRY_BELOW;

/** Is this reading dry at this level? A level of 0 is off, so nothing is. */
export const isDry = (value: number, dryBelow: number): boolean => dryBelow > 0 && value < dryBelow;

/**
 * Set (0 = off) or clear (undefined = back to the default) a probe's level. Linked sensors on the same
 * entity lose their own older level, so there is only ever one. The same garden comes back when nothing changes.
 */
export function setProbeDryBelow(garden: Garden, entityId: string, level: number | undefined): Garden {
  const next = cleanDryBelow(level);
  const stale = !!garden.sensors?.some((s) => s.moisture === entityId && s.dryBelow !== undefined);
  if (!stale && garden.probeDryBelow?.[entityId] === next) return garden;
  const { [entityId]: _old, ...levels } = garden.probeDryBelow ?? {};
  if (next != null) levels[entityId] = next;
  const { probeDryBelow: _map, ...rest } = garden;
  return {
    ...rest,
    ...(Object.keys(levels).length ? { probeDryBelow: levels } : {}),
    ...(stale ? { sensors: garden.sensors!.map((s) => {
      if (s.moisture !== entityId) return s;
      const { dryBelow: _level, ...sensor } = s;
      return sensor;
    }) } : {}),
  };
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
