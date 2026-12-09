// Soil-moisture probes from Home Assistant, numbered #1, #2, … and assigned to a single planting.
// A probe sits in one spot at a time, so a probe belongs to at most one planting in the whole garden.
import type { Bed, BedPlanting, Garden } from './types.ts';
import { PLANT_BY_ID } from './plants.ts';
import { entityReading, sensorProblem, type EntityReading, type SensorProblem } from './sensors.ts';

/** The slice of a Home Assistant entity that probe discovery needs (what `/api/ha/entities` returns). */
export interface ProbeEntity {
  id: string;
  name: string;
  state: string;
  unit?: string;
  deviceClass?: string;
  reportedAt?: string;
  changedAt?: string;
}

export interface SoilProbe {
  /** HA entity id. */
  id: string;
  /** Friendly name from HA. */
  name: string;
  /** Display number: the one in its name, or the next free one for a probe with none. */
  number: number;
  /** "#2" */
  label: string;
  /** True when the number came from the entity id / name (false = handed out by order). */
  named: boolean;
  reading: EntityReading;
}

/** Default "dry below" level (percent) for a probe on a planting, when no linked sensor sets one. */
export const DEFAULT_PROBE_DRY_BELOW = 30;

const SOIL_WORDS = /soil|garden|plant|\bbeds?\b|grow|veg|herb|tomato|\bpots?\b|planter/i;
const NOT_SOIL = /leak|flood|basement|bath|sump|washer|dishwasher|laundry|toilet|sink|roof|crawl/i;
const SOIL_NAME = /soil[\s_-]*(moisture|sensor|probe)|moisture[\s_-]*(sensor|probe)|\bmoisture\b/i;
const KEYWORD_NUMBER = /(?:sensor|probe|moisture|soil|no\.?|number|nr)[\s_-]*0*(\d{1,2})(?![\d])/i;
const HASH_NUMBER = /#\s*0*(\d{1,2})(?![\d])/;

/** An explicit probe number in a name or id: "#2", "Soil Sensor 2", "Moisture 03", `soil_moisture_2`, `garden_soil_02_moisture`. */
export function probeNumberFrom(text: string | undefined): number | null {
  if (!text) return null;
  const s = text.replace(/_/g, ' ');
  const m = s.match(HASH_NUMBER) ?? s.match(KEYWORD_NUMBER);
  const n = m ? parseInt(m[1], 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Is this a soil-moisture probe? Plain `sensor.*` entities only (a binary leak detector isn't one).
 * Anything HA calls a moisture sensor counts unless it is clearly a leak / washer / bathroom one;
 * otherwise the name has to say soil moisture. An unavailable probe still counts: it should show up,
 * marked, rather than vanish.
 */
export function isSoilMoistureEntity(e: ProbeEntity): boolean {
  if (!e.id.startsWith('sensor.')) return false;
  const text = `${e.id.slice(7)} ${e.name}`.replace(/_/g, ' ');
  const gone = e.state === 'unavailable' || e.state === 'unknown';
  if (e.deviceClass && e.deviceClass !== 'moisture') return false;
  // Statistics helpers (…_24h_average, …_mean) are not probes.
  if (/(_|\s)(average|mean|min|max|stat|stats|trend|forecast|battery|rssi|signal|lqi|linkquality)(\s|_|$)/i.test(text) || /\d+h\b/i.test(text)) return false;
  if (e.deviceClass === 'moisture') return !NOT_SOIL.test(text) || SOIL_WORDS.test(text.replace(NOT_SOIL, ''));
  // No device class: needs "soil moisture"/"moisture sensor" in its name, and a number or percentage to read (or be unavailable).
  if (!SOIL_NAME.test(text)) return false;
  if (gone) return true;
  return e.unit === '%' || (e.unit === undefined && Number.isFinite(parseFloat(e.state)));
}

/** Natural order: the lowest number first. Names compare as text with numbers read as numbers. */
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/**
 * Every soil-moisture probe in Home Assistant, numbered. A number in the entity id or name is kept
 * ("Soil Sensor 2" → #2); a number two probes claim goes to the first (by entity id) and the other is
 * numbered like an unnumbered one. Unnumbered probes are listed after the numbered ones, alphabetically,
 * and take the next free numbers after the highest one in use.
 */
export function discoverSoilProbes(entities: ProbeEntity[]): SoilProbe[] {
  const found = entities.filter(isSoilMoistureEntity).sort((a, b) => collator.compare(a.id, b.id));
  const claimed = new Map<number, ProbeEntity>();
  const loose: ProbeEntity[] = [];
  for (const e of found) {
    const n = probeNumberFrom(e.name) ?? probeNumberFrom(e.id.slice(7));
    if (n != null && !claimed.has(n)) claimed.set(n, e);
    else loose.push(e);
  }
  let next = Math.max(0, ...claimed.keys());
  const make = (e: ProbeEntity, number: number, named: boolean): SoilProbe => ({
    id: e.id, name: e.name || e.id, number, label: `#${number}`, named,
    reading: entityReading({ state: e.state, attributes: { unit_of_measurement: e.unit }, last_reported: e.reportedAt, last_changed: e.changedAt }),
  });
  const out = [...claimed.entries()].map(([n, e]) => make(e, n, true));
  loose.sort((a, b) => collator.compare(a.name || a.id, b.name || b.id) || collator.compare(a.id, b.id));
  for (const e of loose) out.push(make(e, ++next, false));
  return out.sort((a, b) => a.number - b.number);
}

/** "#2" for a probe entity: its discovered number, else one in its id, else the entity id's tail. */
export function probeLabel(entityId: string, probes?: SoilProbe[]): string {
  const p = probes?.find((x) => x.id === entityId);
  if (p) return p.label;
  const n = probeNumberFrom(entityId.replace(/^[^.]*\./, ''));
  return n != null ? `#${n}` : entityId.replace(/^[^.]*\./, '');
}

/** What is wrong with a probe's reading (offline, silent for 6 h+), or null when it is live. */
export const probeProblem = (p: SoilProbe | undefined, nowMs: number): SensorProblem | null => sensorProblem(p?.reading, nowMs);

// ---------- assignment ----------

export interface ProbeHolder {
  bedId: string;
  bedName: string;
  plantingId: string;
  plantId: string;
  plantName: string;
  /** In the ground now (planted and not pulled). */
  live: boolean;
  /** Pulled already (a probe left on a finished planting). */
  pulled: boolean;
  /** "Bed 1 · Roma Tomato" */
  text: string;
}

const holderOf = (bed: Bed, pl: BedPlanting): ProbeHolder => {
  const plantName = PLANT_BY_ID[pl.plantId]?.name ?? pl.plantId;
  return { bedId: bed.id, bedName: bed.name, plantingId: pl.id, plantId: pl.plantId, plantName, live: !!pl.plantedOn && !pl.removedOn, pulled: !!pl.removedOn, text: `${bed.name} · ${plantName}` };
};

/** Which planting each probe entity is on. A probe is on one planting at a time; if a file says otherwise, a live one wins. */
export function probeHolders(garden: Garden): Map<string, ProbeHolder> {
  const out = new Map<string, ProbeHolder>();
  for (const b of garden.beds)
    for (const pl of b.plantings) {
      if (!pl.soilSensorEntity) continue;
      const h = holderOf(b, pl);
      const prev = out.get(pl.soilSensorEntity);
      if (!prev || (h.live && !prev.live)) out.set(pl.soilSensorEntity, h);
    }
  return out;
}

/** The entity ids any planting reads. */
export const plantingProbeIds = (garden: Garden): string[] => [...new Set(garden.beds.flatMap((b) => b.plantings.map((p) => p.soilSensorEntity)).filter((x): x is string => !!x))];

/**
 * Put a probe on a planting (or take it off with `null`). The probe leaves whichever planting held it
 * before, since it can only be in one place. The same garden object comes back when nothing changes.
 */
export function assignPlantingSoilSensor(garden: Garden, bedId: string, plantingId: string, entityId: string | null): Garden {
  const id = entityId?.trim() || undefined;
  let changed = false;
  const beds = garden.beds.map((b) => {
    let bedChanged = false;
    const plantings = b.plantings.map((p) => {
      const target = b.id === bedId && p.id === plantingId;
      if (target) {
        if (p.soilSensorEntity === id) return p;
        bedChanged = true;
        const { soilSensorEntity: _old, ...rest } = p;
        return id ? { ...rest, soilSensorEntity: id } : rest;
      }
      if (id && p.soilSensorEntity === id) {
        bedChanged = true;
        const { soilSensorEntity: _old, ...rest } = p;
        return rest;
      }
      return p;
    });
    if (!bedChanged) return b;
    changed = true;
    return { ...b, plantings };
  });
  return changed ? { ...garden, beds } : garden;
}

// ---------- dry alerts ----------

export interface PlantingProbeAlert {
  bedId: string;
  bedName: string;
  plantingId: string;
  plantId: string;
  plantName: string;
  entityId: string;
  label: string;
  value: number;
  dryBelow: number;
}

/** The "dry below" level for a probe: a linked sensor's own level if it has one, else 30%. */
export function probeDryBelow(garden: Garden, entityId: string): number {
  const linked = (garden.sensors ?? []).find((s) => s.moisture === entityId && s.dryBelow != null);
  return linked?.dryBelow ?? DEFAULT_PROBE_DRY_BELOW;
}

/**
 * Plantings in the ground whose probe reads below its dry level. `values` are the readings safe to act on
 * (`freshValues`): a stale or unavailable probe has none, and never raises an alert.
 */
export function plantingProbeAlerts(garden: Garden, values: Record<string, number | null | undefined>, probes?: SoilProbe[], todayIso?: string): PlantingProbeAlert[] {
  const out: PlantingProbeAlert[] = [];
  for (const b of garden.beds)
    for (const pl of b.plantings) {
      const id = pl.soilSensorEntity;
      if (!id || !pl.plantedOn || pl.removedOn || (todayIso && pl.plantedOn > todayIso)) continue;
      const v = values[id];
      const dryBelow = probeDryBelow(garden, id);
      if (v == null || !Number.isFinite(v) || v >= dryBelow) continue;
      out.push({ bedId: b.id, bedName: b.name, plantingId: pl.id, plantId: pl.plantId, plantName: PLANT_BY_ID[pl.plantId]?.name ?? pl.plantId, entityId: id, label: probeLabel(id, probes), value: v, dryBelow });
    }
  return out;
}
