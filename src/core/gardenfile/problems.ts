// Is this a garden? Everything that comes from outside (a save, a backup file, another program) is checked
// here before it is used, down to the numbers the maps and models rely on.

type Bag = Record<string, unknown>;
export const isObject = (v: unknown): v is Bag => !!v && typeof v === 'object' && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isSize = (v: unknown): v is number => isNumber(v) && v > 0;
const isPoint = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(isNumber);
const within = (v: unknown, max: number) => isNumber(v) && Math.abs(v) <= max;
/** Absent, or a list of objects. */
const isList = (v: unknown): v is Bag[] | null | undefined => v == null || (Array.isArray(v) && v.every(isObject));

const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export function isMonthDay(v: unknown): v is string {
  const m = typeof v === 'string' && /^(\d\d)-(\d\d)$/.exec(v);
  return !!m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= DAYS[+m[1] - 1];
}

export const isIsoDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-/.test(v) && isMonthDay(v.slice(5));

/** Whether something on the site map has a place and a size. */
export function obstacleIsSound(o: Bag): boolean {
  if (typeof o.id !== 'string') return false;
  if (o.kind === 'building') return Array.isArray(o.points) && o.points.length >= 3 && o.points.every(isPoint) && isNumber(o.heightFt);
  if (o.kind === 'tree') return [o.x, o.y, o.heightFt, o.trunkHeightFt].every(isNumber) && isSize(o.canopyRadiusFt);
  if (o.kind === 'fence') return [o.x1, o.y1, o.x2, o.y2, o.heightFt, o.transmittance].every(isNumber);
  return false;
}

/** Whether a planting names a crop and a square. The crop itself may be one this version doesn't know. */
export const plantingIsSound = (p: Bag): boolean =>
  typeof p.id === 'string' && typeof p.plantId === 'string' && p.plantId !== '' && Number.isInteger(p.col) && Number.isInteger(p.row) && (p.season == null || isNumber(p.season)) &&
  [p.plantedOn, p.plannedOn, p.removedOn, p.sownIndoorsOn].every((d) => d == null || d === '' || isIsoDay(d));

export const entryIsSound = (e: Bag): boolean => typeof e.kind === 'string' && isIsoDay(e.date);
export const packetIsSound = (p: Bag): boolean => typeof p.plantId === 'string';

function siteProblem(site: Bag): string | null {
  if (!within(site.lat, 90)) return 'The latitude must be a number between -90 and 90';
  if (!within(site.lon, 180)) return 'The longitude must be a number between -180 and 180';
  if (!isSize(site.widthFt) || !isSize(site.depthFt)) return 'The lot needs a width and a depth';
  if (!isNumber(site.northDeg)) return 'The direction of north must be a number';
  if (!isMonthDay(site.lastFrost) || !isMonthDay(site.firstFrost)) return 'The frost dates must be month and day, like 04-15';
  if (!isList(site.obstacles)) return 'The list of things on the site map is damaged';
  const broken = site.obstacles?.find((o) => !obstacleIsSound(o));
  if (broken) return `${typeof broken.name === 'string' && broken.name ? `“${broken.name}”` : 'Something'} on the site map is damaged (it needs a place and a size)`;
  return null;
}

function bedProblem(b: unknown, i: number): string | null {
  const name = isObject(b) && typeof b.name === 'string' && b.name ? `“${b.name}”` : `number ${i + 1}`;
  if (!isObject(b) || typeof b.id !== 'string' || !isSize(b.widthFt) || !isSize(b.lengthFt)) return `Bed ${name} is damaged (it needs an id, a width and a length)`;
  if (!isList(b.plantings) || (b.plantings && !b.plantings.every(plantingIsSound))) return `Bed ${name} has a damaged list of plantings`;
  return null;
}

/**
 * Why `g` can't be used as a garden (a message fit to show), or null when it can. Only what `migrateGarden`
 * can't fill in. Whatever `migrateGarden` returns for a garden that passes, passes again.
 */
export function gardenProblem(g: unknown): string | null {
  if (!isObject(g) || g.version !== 1 || !isObject(g.site) || !Array.isArray(g.beds)) return 'Not a Jardin garden file';
  if (!isList(g.journal) || (g.journal && !g.journal.every(entryIsSound))) return 'The journal is damaged';
  if (!isList(g.seeds) || (g.seeds && !g.seeds.every(packetIsSound))) return 'The seed box is damaged';
  const problem = siteProblem(g.site);
  if (problem) return problem;
  const ids = new Set<unknown>();
  for (const [i, b] of g.beds.entries()) {
    const bad = bedProblem(b, i);
    if (bad) return bad;
    if (ids.has(b.id)) return `Two beds have the same id (${b.id})`;
    ids.add(b.id);
  }
  return null;
}
