// Opening the server's own garden.json. An import can be refused, but the file that is already in use must
// open: earlier versions checked less, so it may hold something today's checks would turn away. Whatever
// is broken beyond use is set aside, with a note of what it was; the caller keeps a copy of the file first.
import type { Bed, Garden, Site } from '../model/types.ts';
import { DEFAULT_LOT as base } from './defaults.ts';
import { migrateGarden } from './migrate.ts';
import { entryIsSound, gardenProblem, isMonthDay, isObject, obstacleIsSound, packetIsSound, plantingIsSound } from './problems.ts';

export interface Repaired {
  garden: Garden;
  /** What was wrong and what was done about it, one sentence each. Empty for a sound file. */
  notes: string[];
}

const number = (v: unknown, ok: (n: number) => boolean) => typeof v === 'number' && Number.isFinite(v) && ok(v);

/** The garden in `value`, repaired where it has to be; null when there is no garden in it at all. */
export function repairGarden(value: unknown, today = new Date()): Repaired | null {
  if (!gardenProblem(value)) return { garden: migrateGarden(value as Garden, today), notes: [] };
  if (!isObject(value) || value.version !== 1 || !isObject(value.site) || !Array.isArray(value.beds)) return null;

  const notes: string[] = [];
  const keep = <T>(list: unknown, sound: (x: Record<string, unknown>) => boolean, what: string): T[] => {
    const all = Array.isArray(list) ? list : [];
    const good = all.filter((x) => isObject(x) && sound(x));
    if (good.length < all.length) notes.push(`Left out ${all.length - good.length} damaged ${what}`);
    return good as T[];
  };

  const site = { ...value.site } as unknown as Site;
  const reset = (ok: boolean, what: string, patch: Partial<Site>) => {
    if (ok) return;
    Object.assign(site, patch);
    notes.push(`${what} was unusable and has been reset: check it on the Site page`);
  };
  reset(number(site.lat, (n) => Math.abs(n) <= 90) && number(site.lon, (n) => Math.abs(n) <= 180), 'The location', { lat: base.lat, lon: base.lon, frostAt: undefined });
  reset(number(site.widthFt, (n) => n > 0) && number(site.depthFt, (n) => n > 0), 'The size of the lot', { widthFt: base.widthFt, depthFt: base.depthFt });
  reset(number(site.northDeg, () => true), 'The direction of north', { northDeg: 0 });
  reset(isMonthDay(site.lastFrost) && isMonthDay(site.firstFrost), 'The frost dates', { lastFrost: base.lastFrost, firstFrost: base.firstFrost, frostAt: undefined });
  site.obstacles = keep(site.obstacles, obstacleIsSound, 'things on the site map');

  const seen = new Set<string>();
  const beds = keep<Bed>(value.beds, (b) => typeof b.id === 'string' && number(b.widthFt, (n) => n > 0) && number(b.lengthFt, (n) => n > 0), 'beds').map((b) => {
    let id = b.id;
    for (let n = 2; seen.has(id); n++) id = `${b.id}-${n}`;
    seen.add(id);
    if (id !== b.id) notes.push(`Two beds shared the id ${b.id}; one is now ${id}`);
    return { ...b, id, plantings: keep<Bed['plantings'][number]>(b.plantings, plantingIsSound, `plantings in ${b.name ?? id}`) };
  });

  const garden = {
    ...value,
    site,
    beds,
    journal: keep(value.journal, entryIsSound, 'journal entries'),
    seeds: keep(value.seeds, packetIsSound, 'seed packets'),
  } as unknown as Garden;
  return { garden: migrateGarden(garden, today), notes };
}
