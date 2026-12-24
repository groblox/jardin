// Shared domain model. Layout units are feet (square-foot gardening grid);
// physics (water, temperature, radiation) is metric internally and converted for display.

export type SoilType = 'sand' | 'sandy-loam' | 'loam' | 'clay-loam' | 'clay' | 'raised-mix';

/** Map coordinates: x grows right, y grows down, in feet from the top-left corner of the property. */
export type Pt = [number, number];

export type ObstacleSource = 'manual' | 'canopy-map' | 'osm' | 'photo';

interface ObstacleBase {
  id: string;
  name: string;
  /** Where the shape/height came from (absent = drawn by hand). */
  source?: ObstacleSource;
  /** Something the user should double-check, e.g. an imported default height. Cleared once edited. */
  review?: string;
}

/** A vertical prism (house, garage, shed, wall block). */
export interface BuildingObstacle extends ObstacleBase {
  kind: 'building';
  points: Pt[];
  heightFt: number;
}

/** Tree crown modelled as an ellipsoid between trunk height and total height. */
export interface TreeObstacle extends ObstacleBase {
  kind: 'tree';
  x: number;
  y: number;
  canopyRadiusFt: number;
  heightFt: number;
  trunkHeightFt: number;
  deciduous: boolean;
}

/** A thin vertical barrier: fence, hedge, trellis. transmittance 0 = solid. */
export interface FenceObstacle extends ObstacleBase {
  kind: 'fence';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  heightFt: number;
  transmittance: number;
}

export type Obstacle = BuildingObstacle | TreeObstacle | FenceObstacle;

/** A 360° photo taken where a bed might go, used as a direct sun measurement. */
export interface SkyPhoto {
  id: string;
  name: string;
  /** Where the camera stood, in map feet (unset until placed). */
  x?: number;
  y?: number;
  /** GPS position recorded by the camera, if any. */
  gps?: { lat: number; lon: number };
  /** When it was taken (ISO, UTC). */
  takenAt?: string;
  /** Compass bearing of the panorama's centre column. */
  headingDeg: number;
  headingSource: 'camera' | 'sun' | 'manual' | 'unknown';
  /** Sky/obstruction cut-off (0–255); unset = automatic. */
  threshold?: number;
  width: number;
  height: number;
  result?: { sunHours: number; maxSunHours: number; months: number[]; computedAt: string };
}

export interface LidarRef {
  source: string;
  acquired: string | null;
  lat: number;
  lon: number;
  radiusM: number;
  density: number;
  fetchedAt: string;
}

export interface Site {
  name: string;
  lat: number;
  lon: number;
  /** Property extent in feet. */
  widthFt: number;
  depthFt: number;
  /** Map bearing (degrees clockwise from "up" on the map) where true north points. */
  northDeg: number;
  /** Average last spring / first fall frost, "MM-DD". */
  lastFrost: string;
  firstFrost: string;
  /** Where the frost dates were estimated or confirmed. Absent or far away = they need checking. */
  frostAt?: { lat: number; lon: number };
  obstacles: Obstacle[];
  /** Where shade comes from: the traced trees & buildings (default) or an airborne LiDAR scan. */
  shadeSource?: 'traced' | 'lidar';
  /** The LiDAR scan fetched for this site (the height grid itself is cached on the server). */
  lidar?: LidarRef;
  /** 360° sky photos; the images themselves are stored on the server. */
  skyPhotos?: SkyPhoto[];
  /**
   * Georeference: map point (x, y) in feet sits at (lat, lon). Absent = the site lat/lon is the
   * map centre. Kept separate from lat/lon so fine alignment never re-triggers weather fetches.
   */
  geo?: { lat: number; lon: number; x: number; y: number };
  /** Traced property outline (map ft). widthFt/depthFt are then its bounding box. Absent = rectangle. */
  boundary?: Pt[];
  /**
   * Aerial photo / plan drawn under the map for tracing. (x, y) is its top-left corner before turning;
   * `rotDeg` turns it clockwise about its centre.
   */
  underlay?: { dataUrl: string; x: number; y: number; widthFt: number; opacity: number; rotDeg?: number };
}

export interface BedPlanting {
  id: string;
  plantId: string;
  col: number;
  row: number;
  /** Season (year of the spring last frost) this planting belongs to. */
  season: number;
  /** Planned date it goes into the bed (sow or transplant). */
  plannedOn?: string;
  /** ISO date (YYYY-MM-DD) actually seeded or transplanted into the bed. */
  plantedOn?: string;
  /** Date the crop was pulled; frees the square. */
  removedOn?: string;
  method: 'direct' | 'transplant';
  /** Transplants bought as seedlings (no indoor seed starting). Absent = grown from your own seed indoors when the crop can be. */
  bought?: boolean;
  /** ISO date the seeds were sown indoors (transplants you raise yourself). */
  sownIndoorsOn?: string;
  /** Overrides the plant's default plants-per-square. */
  count?: number;
  /** HA soil-moisture probe (e.g. sensor.soil_sensor_2) sitting in this planting. One probe is on one planting at a time; not carried to future plantings. */
  soilSensorEntity?: string;
  /** A short note of the gardener's own (at most 500 characters; see `cleanPlantingNote`). Absent = none. */
  note?: string;
}

export type NutrientLevel = 'low' | 'medium' | 'high' | 'very-high';

export interface SoilTest {
  date: string;
  ph: number;
  organicMatterPct?: number;
  n?: NutrientLevel;
  p?: NutrientLevel;
  k?: NutrientLevel;
}

export type IrrigationMode = 'off' | 'suggest' | 'auto';

export interface BedIrrigation {
  /** HA entity that opens water to this bed: switch.*, valve.* or input_boolean.* */
  valveEntity?: string;
  /** HA soil moisture sensor (%), e.g. sensor.bed1_soil_moisture */
  moistureEntity?: string;
  /** Raw sensor reading when soil is at wilting point / bone dry. */
  sensorDry: number;
  /** Raw sensor reading right after a thorough watering (field capacity). */
  sensorWet: number;
  /** Emitter flow for the whole bed, US gallons per minute. */
  flowGpm: number;
  /** Fraction of applied water that reaches the root zone (drip ≈ 0.9, spray ≈ 0.7). */
  efficiency: number;
  mode: IrrigationMode;
  /** Local hours during which automatic watering may start. */
  windowStartHour: number;
  windowEndHour: number;
  maxMinutes: number;
  /** Skip automatic watering when this much rain (inches) is expected in the next 24h. */
  rainSkipIn: number;
}

export interface Bed {
  id: string;
  name: string;
  /** Top-left corner on the map before the bed is turned (see core/bedgeo.ts). */
  x: number;
  y: number;
  widthFt: number;
  lengthFt: number;
  /** Turned clockwise on the map about the bed's centre, in degrees. The Beds grid always shows it square. */
  rotDeg?: number;
  /** Raised-bed height; used as the height at which sunlight is evaluated. */
  heightFt: number;
  soilDepthIn: number;
  soil: SoilType;
  mulched: boolean;
  plantings: BedPlanting[];
  irrigation: BedIrrigation;
  soilTests?: SoilTest[];
  /** Cached result of the latest growing-season sun analysis for this bed's footprint. */
  analysis?: { sunHours: number; maxSunHours: number; dli: number; computedAt: string; source?: 'model' | 'photo' };
}

export type JournalKind = 'harvest' | 'note' | 'pest' | 'disease' | 'treatment' | 'fertilize' | 'amend' | 'sow' | 'other';

export interface JournalEntry {
  id: string;
  date: string;
  kind: JournalKind;
  bedId?: string;
  plantingId?: string;
  plantId?: string;
  /** Harvest quantity. */
  qty?: number;
  unit?: 'lb' | 'oz' | 'kg' | 'g' | 'count' | 'bunch';
  text?: string;
}

export interface NotifySettings {
  /** Where notifications go: a Home Assistant notify service (default) or Pushover (keys kept on the server). */
  via?: 'ha' | 'pushover';
  /** HA notify service, e.g. "notify.mobile_app_pixel_8". */
  service?: string;
  dailyDigest: boolean;
  digestHour: number;
  frostAlerts: boolean;
  /** Publish per-bed sensors (soil water, next watering) into Home Assistant. */
  publishSensors: boolean;
  /** Where Jardin can be reached from your phone, e.g. "http://garden.local:8787". Notifications link to it (blank = no links). */
  appUrl?: string;
}

/**
 * What the user did about a Today item: finished it ("done"), pushed it back ("snooze", until a date)
 * or ruled it out for the year ("skip"). Kept with the garden, so every device and the daily digest agree.
 */
export interface AgendaMark {
  kind: 'done' | 'snooze' | 'skip';
  /** The garden's date when it was marked. */
  on: string;
  /** Snooze: first day it shows again. Skip: first day of next year (items tied to one date stay hidden for good). */
  until?: string;
}

export type SetupStepId = 'yard' | 'trees' | 'heights' | 'sun' | 'beds';

/** Site & sun step flow: steps the user has pressed Next on (others are detected from the garden). */
export interface SetupState {
  confirmed?: SetupStepId[];
}

/** A Home Assistant device whose temperature / humidity / soil moisture Jardin shows and watches. */
export interface LinkedSensor {
  id: string;
  name: string;
  temperature?: string;
  humidity?: string;
  /** Soil moisture sensor (%). */
  moisture?: string;
  /** Flag the soil as dry (Today + notifications) below this moisture %. A level in `Garden.probeDryBelow` wins. */
  dryBelow?: number;
}

/** A seed packet in the seed box. */
/** A paper-towel germination test: how many of the seeds tried came up. */
export interface GerminationTest {
  /** ISO date the result was counted. */
  date: string;
  tested: number;
  sprouted: number;
}

export interface SeedPacket {
  id: string;
  plantId: string;
  variety?: string;
  /** Year the seed was packed for (printed on the packet) or bought. */
  year?: number;
  /** Rough amount left. */
  amount?: 'full' | 'half' | 'low' | 'empty';
  note?: string;
  /** The latest germination test of this packet (see `core/seeds.ts` for how long it counts). */
  germination?: GerminationTest;
}

export interface Garden {
  version: 1;
  setup?: SetupState;
  site: Site;
  beds: Bed[];
  journal: JournalEntry[];
  /** Seed box (`migrateGarden` fills it in for older saves). */
  seeds?: SeedPacket[];
  notify: NotifySettings;
  sensors?: LinkedSensor[];
  /** "Dry below" moisture % per soil probe, by HA entity id. 0 turns that probe's alerts off; no entry = the default. */
  probeDryBelow?: Record<string, number>;
  /** Today items marked done / snoozed / skipped, by agenda item id. */
  agendaMarks?: Record<string, AgendaMark>;
  /** People the garden feeds. Auto-fill sizes each crop's quantity from it (absent = 2). */
  household?: number;
  updatedAt: string;
}

export interface IrrigationEvent {
  id: string;
  bedId: string;
  /** ISO timestamp */
  start: string;
  minutes: number;
  /** Net depth delivered to the root zone, mm. */
  depthMm: number;
  source: 'manual' | 'auto';
  note?: string;
}

export interface DailyWeather {
  date: string; // YYYY-MM-DD local
  tMaxC: number;
  tMinC: number;
  precipMm: number;
  precipProb?: number;
  et0Mm: number;
  radiationMJ?: number;
  sunshineH?: number;
  weatherCode?: number;
  forecast: boolean;
}

export interface HourlyWeather {
  /** Local time "YYYY-MM-DDTHH:00" */
  time: string[];
  tempC: number[];
  rh: number[];
  precipMm: number[];
}

export interface WeatherBundle {
  lat: number;
  lon: number;
  timezone: string;
  utcOffsetSeconds: number;
  today: string;
  daily: DailyWeather[];
  hourly?: HourlyWeather;
  fetchedAt: string;
}
