import type { Bed, BedIrrigation, BedPlanting, Garden, NotifySettings, Site } from './types.ts';
import { uid, parseIso, isoDate, addDays } from './util.ts';
import { mapToLatLon } from './geo.ts';
import { distanceKm } from './weather.ts';
import { planningYear, seasonFor } from './schedule.ts';
import { plantingInterval, scheduleSlot, seasonOfDate } from './succession.ts';
import { getPlant } from './plants.ts';
import { cleanPlantingNote } from './plantingnote.ts';
import { cleanDryBelow } from './sensors.ts';

export const defaultIrrigation = (): BedIrrigation => ({
  sensorDry: 15,
  sensorWet: 55,
  flowGpm: 0.5,
  efficiency: 0.9,
  mode: 'suggest',
  windowStartHour: 5,
  windowEndHour: 9,
  maxMinutes: 30,
  rainSkipIn: 0.15,
});

export function newBed(partial: Partial<Bed> = {}): Bed {
  return {
    id: uid('bed'),
    name: 'New bed',
    x: 10,
    y: 10,
    widthFt: 4,
    lengthFt: 4,
    heightFt: 1,
    soilDepthIn: 12,
    soil: 'raised-mix',
    mulched: true,
    plantings: [],
    irrigation: defaultIrrigation(),
    ...partial,
  };
}

export const defaultNotify = (): NotifySettings => ({ dailyDigest: true, digestHour: 7, frostAlerts: true, publishSensors: true });

/**
 * The weather/sun location must be the lot itself. Older versions could place the aerial photo
 * (geo) somewhere new while lat/lon stayed at the previous (sample) location.
 */
export function syncLocation(site: Site): Site {
  if (!site.geo) return site;
  const c = mapToLatLon(site, site.widthFt / 2, site.depthFt / 2);
  if (distanceKm(c, site) <= 1) return site;
  return { ...site, lat: +c.lat.toFixed(5), lon: +c.lon.toFixed(5) };
}

/**
 * New frost dates, with every planned (not yet planted) crop of this season or later moved by the
 * same amount — spring plantings by the change in last frost, fall ones by the change in first
 * frost — so sowing, seed-starting and plant-out dates stay right for the new dates.
 */
export function withFrostDates(g: Garden, patch: Partial<Pick<Site, 'lastFrost' | 'firstFrost' | 'frostAt'>>, today = new Date()): { garden: Garden; moved: number } {
  const site = { ...g.site, ...patch };
  const current = seasonOfDate(g.site, today);
  const todayIso = isoDate(today);
  let moved = 0;
  const beds = g.beds.map((b) => ({
    ...b,
    plantings: b.plantings.map((pl) => {
      if (pl.plantedOn || pl.removedOn || !pl.plannedOn || pl.season < current) return pl;
      const was = seasonFor(g.site, pl.season);
      const now = seasonFor(site, pl.season);
      const mid = (was.lastFrost.getTime() + was.firstFrost.getTime()) / 2;
      const d = parseIso(pl.plannedOn);
      const shift = d.getTime() < mid ? now.lastFrost.getTime() - was.lastFrost.getTime() : now.firstFrost.getTime() - was.firstFrost.getTime();
      const days = Math.round(shift / 86400000);
      if (!days) return pl;
      const to = isoDate(addDays(d, days));
      moved++;
      return { ...pl, plannedOn: to < todayIso ? todayIso : to };
    }),
  }));
  return { garden: { ...g, site, beds }, moved };
}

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

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const isSize = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * Why `g` can't be used as a garden (a message fit to show), or null when it can. Only what
 * `migrateGarden` can't fill in: run it on anything that arrives from a file or another program.
 */
export function gardenProblem(g: unknown): string | null {
  if (!isObject(g) || g.version !== 1 || !isObject(g.site) || !Array.isArray(g.beds)) return 'Not a Jardin garden file';
  if (g.site.obstacles != null && !(Array.isArray(g.site.obstacles) && g.site.obstacles.every(isObject))) return 'The list of things on the site map is damaged';
  if (g.journal != null && !(Array.isArray(g.journal) && g.journal.every(isObject))) return 'The journal is damaged';
  if (g.seeds != null && !(Array.isArray(g.seeds) && g.seeds.every(isObject))) return 'The seed box is damaged';
  for (const [i, b] of g.beds.entries()) {
    const name = isObject(b) && typeof b.name === 'string' && b.name ? `“${b.name}”` : `number ${i + 1}`;
    if (!isObject(b) || typeof b.id !== 'string' || !isSize(b.widthFt) || !isSize(b.lengthFt)) return `Bed ${name} is damaged (it needs an id, a width and a length)`;
    if (b.plantings != null && !(Array.isArray(b.plantings) && b.plantings.every(isObject))) return `Bed ${name} has a damaged list of plantings`;
  }
  return null;
}

/** Bring older saved gardens up to the current shape. */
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
    beds: g.beds.map((b) => ({
      ...b,
      soilTests: b.soilTests ?? [],
      // A bed from a hand-written or trimmed file may lack these; the Water page and server read them.
      irrigation: { ...defaultIrrigation(), ...b.irrigation },
      plantings: (b.plantings ?? []).map((pl) => {
        // The note is user text that arrives from any client: keep it clean, and drop it when empty.
        // A planting that needs no change comes back as the very same object.
        let planting = pl;
        if ('note' in pl) {
          const { note, ...rest } = pl;
          const clean = cleanPlantingNote(note);
          if (clean !== note || note === undefined) planting = clean ? { ...rest, note: clean } : rest;
        }
        if (typeof pl.season !== 'number') planting = { ...planting, season: pl.plantedOn ? seasonOfDate(g.site, parseIso(pl.plantedOn)) : plan };
        return cleanProbe(planting);
      }),
    })),
  };
}

/** A sample suburban lot so the app is explorable before you draw your own. */
export function sampleGarden(today = new Date()): Garden {
  const g = sampleGardenRaw();
  const season = planningYear(g.site, today);
  // Plantings for the season being planned, plus last season's crops as rotation history.
  g.beds[0].plantings = g.beds[0].plantings.map((pl) => ({ ...pl, season }));
  g.beds[0].plantings.push(
    { id: 'h1', plantId: 'potato', col: 2, row: 6, method: 'direct', season: season - 1, plantedOn: `${season - 1}-04-05`, removedOn: `${season - 1}-08-01` },
    { id: 'h2', plantId: 'potato', col: 3, row: 6, method: 'direct', season: season - 1, plantedOn: `${season - 1}-04-05`, removedOn: `${season - 1}-08-01` },
    { id: 'h3', plantId: 'bean', col: 0, row: 0, method: 'direct', season: season - 1, plantedOn: `${season - 1}-05-10`, removedOn: `${season - 1}-08-15` },
  );
  // Summer beans succeed the spring lettuce in the same square.
  const bed = g.beds[0];
  const lettuce = bed.plantings.find((p) => p.id === 'p6')!;
  const slot = scheduleSlot({ ...bed, plantings: bed.plantings.filter((p) => p.id !== 'p11') }, g.site, getPlant('bean'), 'direct', 1, 2, season, { earliest: plantingInterval(lettuce, g.site).end });
  const bean = bed.plantings.find((p) => p.id === 'p11')!;
  if (slot.ok) bean.plannedOn = isoDate(slot.start);
  else bed.plantings = bed.plantings.filter((p) => p.id !== 'p11');
  // A second bed already in use this season, so the daily views have something to show.
  const cur = seasonOfDate(g.site, today);
  const ago = (n: number) => isoDate(new Date(today.getTime() - n * 86400000));
  g.beds.push(newBed({
    id: 'bed_sample2', name: 'Bed 2', x: 44, y: 30, widthFt: 4, lengthFt: 4, soil: 'raised-mix',
    plantings: [
      { id: 'f1', plantId: 'kale', col: 0, row: 0, method: 'transplant', season: cur, plantedOn: ago(70) },
      { id: 'f2', plantId: 'kale', col: 1, row: 0, method: 'transplant', season: cur, plantedOn: ago(70) },
      { id: 'f3', plantId: 'spinach', col: 2, row: 0, method: 'direct', season: cur, plantedOn: ago(45) },
      { id: 'f4', plantId: 'spinach', col: 3, row: 0, method: 'direct', season: cur, plantedOn: ago(45) },
      { id: 'f5', plantId: 'leaf-lettuce', col: 0, row: 1, method: 'direct', season: cur, plantedOn: ago(38) },
      { id: 'f6', plantId: 'radish', col: 1, row: 1, method: 'direct', season: cur, plantedOn: ago(30) },
      { id: 'f7', plantId: 'carrot', col: 2, row: 1, method: 'direct', season: cur, plantedOn: ago(80) },
      { id: 'f8', plantId: 'chive', col: 3, row: 3, method: 'transplant', season: cur - 1, plantedOn: `${cur - 1}-05-01` },
    ],
    irrigation: { ...defaultIrrigation(), valveEntity: 'switch.demo_bed_2_valve', moistureEntity: 'sensor.demo_bed_2_soil_moisture' },
  }));
  g.journal.push(
    { id: 'j1', date: ago(12), kind: 'harvest', bedId: 'bed_sample2', plantId: 'kale', plantingId: 'f1', qty: 0.75, unit: 'lb' },
    { id: 'j2', date: ago(5), kind: 'harvest', bedId: 'bed_sample2', plantId: 'radish', plantingId: 'f6', qty: 12, unit: 'count' },
    { id: 'j3', date: ago(9), kind: 'pest', bedId: 'bed_sample2', plantId: 'kale', text: 'Aphids on undersides of two kale leaves — hosed off' },
  );
  g.beds[0].soilTests = [{ date: `${season - 1}-09-15`, ph: 6.4, organicMatterPct: 7, n: 'medium', p: 'high', k: 'medium' }];
  // A few packets in the seed box so the shopping list shows have / old / need.
  g.seeds = [
    { id: 's1', plantId: 'tomato', variety: 'Sungold', year: season - 1, amount: 'half' },
    { id: 's2', plantId: 'carrot', variety: 'Nantes', year: season - 4, amount: 'low' },
    { id: 's3', plantId: 'bean', variety: 'Provider', year: season - 1, amount: 'full' },
    { id: 's4', plantId: 'lettuce', variety: 'Buttercrunch', year: season, amount: 'full' },
  ];
  return g;
}

function sampleGardenRaw(): Garden {
  return {
    version: 1,
    journal: [],
    seeds: [],
    notify: defaultNotify(),
    updatedAt: new Date().toISOString(),
    site: {
      name: 'My yard',
      lat: 39.95,
      lon: -75.16,
      widthFt: 80,
      depthFt: 100,
      northDeg: 0,
      lastFrost: '04-15',
      firstFrost: '10-25',
      frostAt: { lat: 39.95, lon: -75.16 },
      obstacles: [
        { id: 'house', kind: 'building', name: 'House', heightFt: 24, points: [[15, 62], [55, 62], [55, 92], [15, 92]] },
        { id: 'garage', kind: 'building', name: 'Garage', heightFt: 12, points: [[60, 70], [78, 70], [78, 92], [60, 92]] },
        { id: 'oak', kind: 'tree', name: 'Oak', x: 12, y: 18, canopyRadiusFt: 14, heightFt: 45, trunkHeightFt: 10, deciduous: true },
        { id: 'spruce', kind: 'tree', name: 'Spruce', x: 70, y: 12, canopyRadiusFt: 7, heightFt: 30, trunkHeightFt: 2, deciduous: false },
        { id: 'fence-w', kind: 'fence', name: 'West fence', x1: 0.5, y1: 0, x2: 0.5, y2: 100, heightFt: 6, transmittance: 0 },
        { id: 'fence-e', kind: 'fence', name: 'East fence', x1: 79.5, y1: 0, x2: 79.5, y2: 100, heightFt: 6, transmittance: 0 },
      ],
    },
    beds: [
      newBed({
        id: 'bed_sample1',
        name: 'Bed 1',
        x: 36,
        y: 30,
        widthFt: 4,
        lengthFt: 8,
        plantings: [
          { id: 'p1', plantId: 'tomato', col: 0, row: 0, method: 'transplant', season: 0 },
          { id: 'p2', plantId: 'tomato', col: 1, row: 0, method: 'transplant', season: 0 },
          { id: 'p3', plantId: 'basil', col: 2, row: 0, method: 'transplant', season: 0 },
          { id: 'p4', plantId: 'pepper', col: 3, row: 0, method: 'transplant', season: 0 },
          { id: 'p5', plantId: 'carrot', col: 0, row: 2, method: 'direct', season: 0 },
          { id: 'p6', plantId: 'lettuce', col: 1, row: 2, method: 'direct', season: 0 },
          { id: 'p7', plantId: 'radish', col: 2, row: 2, method: 'direct', season: 0 },
          { id: 'p8', plantId: 'bean', col: 3, row: 3, method: 'direct', season: 0 },
          { id: 'p9', plantId: 'eggplant', col: 2, row: 6, method: 'transplant', season: 0 },
          { id: 'p10', plantId: 'spinach', col: 0, row: 5, method: 'direct', season: 0 },
          { id: 'p11', plantId: 'bean', col: 1, row: 2, method: 'direct', season: 0, plannedOn: '' },
        ],
        irrigation: { ...defaultIrrigation(), valveEntity: 'switch.demo_bed_1_valve', moistureEntity: 'sensor.demo_bed_1_soil_moisture' },
      }),
    ],
  };
}
