// Bringing saved gardens up to the current shape.
import { syncLocation } from './location.ts';
import { defaultIrrigation, defaultNotify, newBed } from './defaults.ts';
import type { Bed, BedIrrigation, BedPlanting, Garden, Site } from '../model/types.ts';
import { parseIso } from '../shared/util.ts';
import { planningYear } from '../planning/schedule.ts';
import { seasonOfDate } from '../planning/occupancy.ts';
import { cleanPlantingNote } from '../model/plantingnote.ts';
import { SOILS } from '../water/soilwater.ts';
import { cleanDryBelow } from '../water/sensors.ts';

/** A planting's soil probe id, trimmed; dropped when empty or not a string. The same object back when it is already clean. */
function cleanProbe(pl: BedPlanting): BedPlanting {
  if (!('soilSensorEntity' in pl)) return pl;
  const v = typeof pl.soilSensorEntity === 'string' ? pl.soilSensorEntity.trim() : '';
  if (v && v === pl.soilSensorEntity) return pl;
  const { soilSensorEntity: _drop, ...rest } = pl;
  return v ? { ...rest, soilSensorEntity: v } : rest;
}

/** Per-probe "dry below" levels kept to whole percentages (0 = off); junk entries and an empty map are dropped. */
function cleanProbeLevels(levels: unknown): Record<string, number> | undefined {
  if (!levels || typeof levels !== 'object' || Array.isArray(levels)) return undefined;
  const out = Object.entries(levels).flatMap(([id, v]) => {
    const level = cleanDryBelow(v);
    return id.trim() && level != null ? [[id.trim(), level] as const] : [];
  });
  return out.length ? Object.fromEntries(out) : undefined;
}

/** A planting with its season, a clean note and a clean probe. One that needs no change comes back as the very same object. */
function migratePlanting(pl: BedPlanting, site: Site, plan: number): BedPlanting {
  let planting = pl;
  if ('note' in pl) {
    // The note is user text that arrives from any client: keep it clean, and drop it when empty.
    const { note, ...rest } = pl;
    const clean = cleanPlantingNote(note);
    if (clean !== note || note === undefined) planting = clean ? { ...rest, note: clean } : rest;
  }
  if (pl.method !== 'direct' && pl.method !== 'transplant') planting = { ...planting, method: 'direct' };
  if (typeof pl.season !== 'number') planting = { ...planting, season: pl.plantedOn ? seasonOfDate(site, parseIso(pl.plantedOn)) : plan };
  return cleanProbe(planting);
}

/** The value where it is a usable number, else what a new bed would have. */
const orDefault = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** A bed with everything the pages and the models read. A hand-written or trimmed file may leave things out. */
function migrateBed(b: Bed, site: Site, plan: number): Bed {
  const fresh = newBed();
  const irrigation = { ...fresh.irrigation, ...b.irrigation };
  for (const [key, value] of Object.entries(defaultIrrigation()) as [keyof BedIrrigation, unknown][])
    if (typeof value === 'number') Object.assign(irrigation, { [key]: orDefault(irrigation[key], value) });
  return {
    ...b,
    name: typeof b.name === 'string' ? b.name : fresh.name,
    x: orDefault(b.x, fresh.x),
    y: orDefault(b.y, fresh.y),
    heightFt: orDefault(b.heightFt, fresh.heightFt),
    soilDepthIn: orDefault(b.soilDepthIn, fresh.soilDepthIn),
    soil: Object.hasOwn(SOILS, b.soil) ? b.soil : fresh.soil,
    mulched: b.mulched ?? fresh.mulched,
    soilTests: b.soilTests ?? [],
    irrigation,
    plantings: (b.plantings ?? []).map((pl) => migratePlanting(pl, site, plan)),
  };
}

/** Bring older saved gardens up to the current shape. Fields this version doesn't know are kept. */
export function migrateGarden(g: Garden, today = new Date()): Garden {
  const plan = planningYear(g.site, today);
  const { probeDryBelow: savedLevels, ...saved } = g;
  const probeDryBelow = cleanProbeLevels(savedLevels);
  return {
    ...saved,
    ...(probeDryBelow ? { probeDryBelow } : {}),
    site: syncLocation(Array.isArray(g.site.obstacles) ? g.site : { ...g.site, obstacles: [] }),
    journal: Array.isArray(g.journal) ? g.journal : [],
    seeds: Array.isArray(g.seeds) ? g.seeds : [],
    notify: { ...defaultNotify(), ...(g.notify ?? {}) },
    sensors: Array.isArray(g.sensors) ? g.sensors : [],
    beds: g.beds.map((b) => migrateBed(b, g.site, plan)),
  };
}
