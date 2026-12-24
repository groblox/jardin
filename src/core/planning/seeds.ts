// Seed box and the season's seed / plant shopping list: how many seeds to sow or start indoors
// for the plan (allowing for germination and seed age, or a recent germination test of the packet),
// what to buy as plants, crowns or sets, and by when.
// Indoor starts use the same rules as the Seed starting card (seedstart.ts): own-seed transplants only,
// the same sowing date and the same cell count.
import type { BedPlanting, Garden, GerminationTest, SeedPacket } from '../model/types.ts';
import { PLANT_BY_ID, type PlantType } from '../crops/plants.ts';
import { plantCount } from './bed.ts';
import { plantingStart } from './occupancy.ts';
import { cellsFor, sowIndoorsDate, startsIndoors } from './seedstart.ts';
import { fmtDate, isoDate, parseIso } from '../shared/util.ts';

/** Typical germination of fresh seed (fraction). Planning figures, not guarantees. */
export const GERMINATION: Record<string, number> = {
  tomato: 0.85, 'cherry-tomato': 0.85, pepper: 0.75, eggplant: 0.7, lettuce: 0.8, 'leaf-lettuce': 0.8, spinach: 0.7,
  kale: 0.8, chard: 0.75, broccoli: 0.8, cabbage: 0.8, cauliflower: 0.75, carrot: 0.6, beet: 0.7, radish: 0.85,
  turnip: 0.8, onion: 0.7, scallion: 0.7, leek: 0.7, pea: 0.8, bean: 0.8, 'pole-bean': 0.8, cucumber: 0.85,
  zucchini: 0.85, 'winter-squash': 0.8, melon: 0.8, corn: 0.75, basil: 0.8, parsley: 0.6, cilantro: 0.7, dill: 0.6,
  chive: 0.65, thyme: 0.6, sage: 0.65, marigold: 0.75, nasturtium: 0.8, sunflower: 0.8,
  jalapeno: 0.75, cayenne: 0.75, habanero: 0.65, poblano: 0.75, 'banana-pepper': 0.75, tomatillo: 0.8, okra: 0.65,
  peanut: 0.7, 'brussels-sprouts': 0.8, kohlrabi: 0.8, 'bok-choy': 0.85, collards: 0.8, arugula: 0.85, celery: 0.55,
  parsnip: 0.5, fennel: 0.7, pumpkin: 0.8, watermelon: 0.8, oregano: 0.6,
  cowpea: 0.8, 'yardlong-bean': 0.75, 'malabar-spinach': 0.6, amaranth: 0.8, fava: 0.8, edamame: 0.75, butternut: 0.8,
  'yellow-squash': 0.85, mizuna: 0.85, daikon: 0.8, 'napa-cabbage': 0.8, 'ground-cherry': 0.7, 'bitter-melon': 0.7,
  'sour-gherkin': 0.7, 'garden-huckleberry': 0.8,
};

/** Years seed typically stays viable when stored cool and dry. */
export const SEED_LIFE_YEARS: Record<string, number> = {
  tomato: 4, 'cherry-tomato': 4, pepper: 2, eggplant: 4, lettuce: 3, 'leaf-lettuce': 3, spinach: 2, kale: 4, chard: 4,
  broccoli: 3, cabbage: 4, cauliflower: 4, carrot: 3, beet: 4, radish: 4, turnip: 4, onion: 1, scallion: 1, leek: 2,
  pea: 3, bean: 3, 'pole-bean': 3, cucumber: 5, zucchini: 4, 'winter-squash': 4, melon: 5, corn: 2, basil: 5,
  parsley: 1, cilantro: 5, dill: 3, chive: 2, thyme: 3, sage: 3, marigold: 2, nasturtium: 5, sunflower: 5,
  jalapeno: 2, cayenne: 2, habanero: 2, poblano: 2, 'banana-pepper': 2, tomatillo: 3, okra: 2, peanut: 1,
  'brussels-sprouts': 4, kohlrabi: 4, 'bok-choy': 3, collards: 4, arugula: 3, celery: 3, parsnip: 1, fennel: 3,
  pumpkin: 4, watermelon: 4, oregano: 2,
  cowpea: 3, 'yardlong-bean': 3, 'malabar-spinach': 2, amaranth: 4, fava: 3, edamame: 2, butternut: 4, 'yellow-squash': 4,
  mizuna: 4, daikon: 4, 'napa-cabbage': 4, 'ground-cherry': 3, 'bitter-melon': 3, 'sour-gherkin': 5, 'garden-huckleberry': 4,
};

/** Crops normally planted from something other than seed. */
const PROPAGULE: Record<string, string> = {
  potato: 'seed potatoes (pieces with 2+ eyes)',
  garlic: 'cloves (from seed garlic, not the grocery store)',
  'sweet-potato': 'slips (rooted sprouts) from a nursery or your own sprouted tubers',
  asparagus: '1-year-old crowns',
  strawberry: 'plants or bare-root crowns',
  mint: 'a plant (mint rarely comes true from seed)',
};
const SETS = new Set(['potato', 'garlic']);

/**
 * What gets bought for this planting instead of grown from your own seed (seed potatoes, crowns,
 * nursery plants…), or null when it starts from seed. Same rule as the shopping list below.
 */
export function boughtAs(pl: BedPlanting, plant: PlantType): string | null {
  if (PROPAGULE[plant.id]) return PROPAGULE[plant.id];
  if (pl.method === 'transplant' && !startsIndoors(pl, plant)) return 'plants';
  return null;
}

/** Spares for thinning, damping-off and slugs. */
const SAFETY = 1.25;

/** A germination test stands in for the age estimate for this long after the day it was done. */
export const GERM_TEST_MONTHS = 12;
/** A current test with less than this share sprouted means the packet should be replaced. */
export const GERM_REPLACE_BELOW = 0.5;
/** Lowest rate a seed count is ever divided by, so a 0 % test can't ask for infinitely many seeds. */
export const GERM_FLOOR = 0.1;

export type SeedStatus = 'have' | 'old' | 'replace' | 'need' | 'buy';

export interface SeedNeed {
  plantId: string;
  how: 'start-indoors' | 'direct-sow' | 'buy-plants' | 'plant-sets';
  /** Plants that end up in the beds. */
  plants: number;
  plantings: number;
  /** Seeds to sow (start-indoors / direct-sow). */
  seeds?: number;
  /** Cells or pots to fill when starting indoors. */
  cells?: number;
  /** Have the seed or plants on hand by this date (the first indoor sowing / sowing / planting date). */
  by: string;
  packets: SeedPacket[];
  status: SeedStatus;
  note?: string;
}

export function seedAge(p: SeedPacket, seasonYear: number): number | null {
  return p.year == null ? null : seasonYear - p.year;
}

/** Past its typical storage life for this season (worth a germination test before relying on it). */
export function isSeedOld(p: SeedPacket, seasonYear: number): boolean {
  const age = seedAge(p, seasonYear);
  return age != null && age > (SEED_LIFE_YEARS[p.plantId] ?? 3);
}

/** Why a germination test can't be right, or null when it is possible. `today` also rules out future dates. */
export function germinationError(t: GerminationTest, today?: Date): string | null {
  const realDay = typeof t.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && isoDate(parseIso(t.date)) === t.date;
  if (!realDay) return 'Enter the date of the test.';
  if (today && t.date > isoDate(today)) return 'The test date is in the future.';
  if (!Number.isInteger(t.tested) || t.tested < 1) return 'Seeds tested must be a whole number, 1 or more.';
  if (!Number.isInteger(t.sprouted) || t.sprouted < 0) return 'Seeds sprouted must be a whole number, 0 or more.';
  if (t.sprouted > t.tested) return 'More seeds sprouted than were tested.';
  return null;
}

/** The packet's logged test; an impossible one (a hand-edited or imported file) is ignored. */
export function loggedTest(p: SeedPacket): GerminationTest | null {
  return p.germination && !germinationError(p.germination) ? p.germination : null;
}

export function germinationRate(t: GerminationTest): number {
  return t.sprouted / t.tested;
}

/** The logged test if it still counts on `asOf`: up to and including `GERM_TEST_MONTHS` after it was done. */
export function currentTest(p: SeedPacket, asOf: Date): GerminationTest | null {
  const t = loggedTest(p);
  if (!t) return null;
  const until = parseIso(t.date);
  until.setMonth(until.getMonth() + GERM_TEST_MONTHS);
  return isoDate(asOf) <= isoDate(until) ? t : null;
}

/** The day a test has to be current for: when the seed goes in (`by`), never earlier than today. */
export function sowingAsOf(by: string | undefined, today: Date): Date {
  return by && by > isoDate(today) ? parseIso(by) : today;
}

/** "7/10 on Feb 3" (with the year when it isn't this one). */
export function germinationLabel(t: GerminationTest, today: Date = new Date()): string {
  const year = parseIso(t.date).getFullYear() === today.getFullYear() ? undefined : ('numeric' as const);
  return `${t.sprouted}/${t.tested} on ${fmtDate(t.date, { month: 'short', day: 'numeric', year })}`;
}

export type PacketCondition = 'ok' | 'old' | 'replace';

/** A current test decides; without one, only the packet's age does. */
export function packetCondition(p: SeedPacket, seasonYear: number, asOf: Date): PacketCondition {
  const t = currentTest(p, asOf);
  if (t) return germinationRate(t) < GERM_REPLACE_BELOW ? 'replace' : 'ok';
  return isSeedOld(p, seasonYear) ? 'old' : 'ok';
}

/**
 * Expected germination for a packet in a season: its germination test while that counts on `asOf`
 * (never below `GERM_FLOOR`), otherwise the typical figure for the crop allowing for age.
 */
export function expectedGermination(plantId: string, packet: SeedPacket | undefined, seasonYear: number, asOf: Date = new Date()): number {
  const g = GERMINATION[plantId] ?? 0.75;
  if (!packet) return g;
  const test = currentTest(packet, asOf);
  if (test) return Math.max(GERM_FLOOR, germinationRate(test));
  const age = seedAge(packet, seasonYear);
  if (age == null) return g;
  const life = SEED_LIFE_YEARS[plantId] ?? 3;
  if (age > life) return g * 0.5;
  if (age === life) return g * 0.85;
  return g;
}

/** Usable packets for a crop, freshest first. */
export function packetsFor(garden: Garden, plantId: string): SeedPacket[] {
  return (garden.seeds ?? [])
    .filter((p) => p.plantId === plantId && p.amount !== 'empty')
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}

/** The logged test if it failed, however long ago. */
function failedTest(p: SeedPacket): GerminationTest | null {
  const t = loggedTest(p);
  return t && germinationRate(t) < GERM_REPLACE_BELOW ? t : null;
}

/** Which packet to sow from comes first: sound ones, then once-failed, then old, then to-be-replaced. */
function packetRank(p: SeedPacket, seasonYear: number, asOf: Date): number {
  const c = packetCondition(p, seasonYear, asOf);
  if (c === 'replace') return 3;
  if (c === 'old') return 2;
  return failedTest(p) && !currentTest(p, asOf) ? 1 : 0;
}

/**
 * Failed packets the shopping table doesn't already cover: their crop needs no seed in this plan and
 * every packet of it you have failed its test. They still belong on the shopping list.
 */
export function packetsToReplace(garden: Garden, needs: SeedNeed[], seasonYear: number, today: Date = new Date()): SeedPacket[] {
  const listed = new Set(needs.filter((n) => n.seeds != null).map((n) => n.plantId));
  return (garden.seeds ?? []).filter(
    (p) => p.amount !== 'empty' && !listed.has(p.plantId) && packetsFor(garden, p.plantId).every((x) => packetCondition(x, seasonYear, today) === 'replace'),
  );
}

/**
 * What the season's plan still needs: everything planned but not yet in the ground (or, for indoor
 * starts, not yet sown), grouped by crop and how it starts. Sorted by the date you need it.
 */
export function seedNeeds(garden: Garden, seasonYear: number, today: Date = new Date()): SeedNeed[] {
  const site = garden.site;
  const groups = new Map<string, SeedNeed>();
  for (const bed of garden.beds)
    for (const pl of bed.plantings) {
      const plant = PLANT_BY_ID[pl.plantId];
      if (!plant || pl.season !== seasonYear || pl.plantedOn || pl.removedOn) continue;
      const start = plantingStart(pl, site);
      let how: SeedNeed['how'];
      let by = start;
      if (PROPAGULE[plant.id]) how = SETS.has(plant.id) ? 'plant-sets' : 'buy-plants';
      else if (startsIndoors(pl, plant)) {
        if (pl.sownIndoorsOn) continue; // the seed is already in the cells
        how = 'start-indoors';
        by = sowIndoorsDate(plant, start);
      } else if (pl.method === 'transplant') how = 'buy-plants';
      else how = 'direct-sow';
      const key = `${plant.id}|${how}`;
      const n = plantCount(pl, plant);
      const g = groups.get(key);
      if (g) {
        g.plants += n;
        g.plantings++;
        if (isoDate(by) < g.by) g.by = isoDate(by);
      } else {
        groups.set(key, { plantId: plant.id, how, plants: n, plantings: 1, by: isoDate(by), packets: [], status: 'need' });
      }
    }

  const out = [...groups.values()];
  for (const need of out) {
    if (need.how === 'plant-sets' || need.how === 'buy-plants') {
      need.status = 'buy';
      need.note = PROPAGULE[need.plantId] ? `Plant ${PROPAGULE[need.plantId]}` : 'Bought as plants (no indoor start planned)';
      continue;
    }
    const asOf = sowingAsOf(need.by, today);
    need.packets = packetsFor(garden, need.plantId).sort((a, b) => packetRank(a, seasonYear, asOf) - packetRank(b, seasonYear, asOf));
    const best = need.packets[0];
    const condition = best && packetCondition(best, seasonYear, asOf);
    // A failed packet gets replaced, so count for the fresh seed that will be sown instead.
    const germ = expectedGermination(need.plantId, condition === 'replace' ? undefined : best, seasonYear, asOf);
    const bySeed = Math.ceil((need.plants / germ) * SAFETY);
    if (need.how === 'start-indoors') {
      // Two seeds per cell, thinned to the strongest (as the seed-starting instructions say).
      need.cells = cellsFor(need.plants);
      need.seeds = Math.max(2 * need.cells, bySeed);
    } else need.seeds = bySeed;
    if (!best) {
      need.status = 'need';
      continue;
    }
    const test = currentTest(best, asOf);
    const failed = failedTest(best);
    const stale = failed && !test ? `Its last test (${germinationLabel(failed, today)}) failed but is over ${GERM_TEST_MONTHS} months old by sowing time — test again` : '';
    if (test && condition === 'replace') {
      need.status = 'replace';
      need.note = `Packet tested ${germinationLabel(test, today)}, under ${GERM_REPLACE_BELOW * 100}% — buy fresh seed`;
    } else if (condition === 'old') {
      need.status = 'old';
      need.note = `Packet from ${best.year} is past the usual ${SEED_LIFE_YEARS[need.plantId] ?? 3}-year life — test 10 seeds on a damp paper towel and log the result, or buy fresh`;
      if (stale) need.note += `. ${stale}`;
    } else {
      need.status = 'have';
      if (test) need.note = `Counted from your germination test: ${germinationLabel(test, today)}`;
      else if (stale) need.note = stale;
    }
  }
  return out.sort((a, b) => a.by.localeCompare(b.by) || (PLANT_BY_ID[a.plantId]?.name ?? '').localeCompare(PLANT_BY_ID[b.plantId]?.name ?? ''));
}

export const NEED_LABEL: Record<SeedNeed['how'], string> = {
  'start-indoors': 'Start indoors',
  'direct-sow': 'Sow in bed',
  'buy-plants': 'Buy plants',
  'plant-sets': 'Plant sets',
};

/** Plain-text shopping list (for copying into a note or seed order). `replace`: see `packetsToReplace`. */
export function shoppingListText(needs: SeedNeed[], seasonYear: number, replace: SeedPacket[] = [], today: Date = new Date()): string {
  const lines = [`Jardin — seeds & plants for ${seasonYear}`];
  const toBuy = needs.filter((n) => n.status !== 'have');
  for (const n of toBuy) {
    const p = PLANT_BY_ID[n.plantId];
    const qty = n.how === 'start-indoors' || n.how === 'direct-sow' ? `${n.seeds} seeds` : `${n.plants} ${n.how === 'plant-sets' ? 'sets' : 'plants'}`;
    const why = n.status === 'old' ? ' — replace old packet' : n.status === 'replace' ? ' — replace packet that failed its germination test' : '';
    lines.push(`- ${p?.name ?? n.plantId}: ${qty} (${NEED_LABEL[n.how].toLowerCase()} by ${n.by})${why}`);
  }
  for (const pk of replace) {
    const t = loggedTest(pk);
    const name = `${PLANT_BY_ID[pk.plantId]?.name ?? pk.plantId}${pk.variety ? ` (${pk.variety})` : ''}`;
    lines.push(`- ${name}: replace packet${t ? ` (tested ${germinationLabel(t, today)})` : ''}`);
  }
  if (!toBuy.length && !replace.length) lines.push('Everything in the plan is covered by your seed box.');
  return lines.join('\n');
}
