// What to grow and how many: the judgement half of auto-fill. Claude (through the server) answers it
// from the crops the gardener picked, the household and the room available; when Claude isn't linked,
// or doesn't answer, a built-in estimate stands in. Where each plant goes is core/autofill.ts.
//
// Everything Claude says is treated as untrusted: only crops from the catalogue are accepted, plant
// counts are clamped to what the beds can hold, and text is trimmed. Nothing it returns is ever used
// as a coordinate, a date or a file name.
import { PLANT_BY_ID, type PlantType } from '../crops/plants.ts';
import { emptySquares, squaresFor, squaresPerPlant, type FillBed, type FillOptions, type Wanted } from './autofill/model.ts';
import { fillCandidates } from './autofill/plan.ts';
import { isoDate } from '../shared/util.ts';
import type { SoilType } from '../model/types.ts';

/**
 * What goes to the server (and on to Claude): garden facts only — no name, address or coordinates, no
 * bed names. Crops travel as catalogue ids, so nothing typed by hand reaches the prompt.
 */
export interface AdviceRequest {
  season: number;
  household: number;
  today: string;
  frost: { last: string; first: string };
  beds: { w: number; h: number; free: number; sun?: number; soil: SoilType }[];
  picks: { id: string; fixed?: number }[];
  /** Crops that could fill the space left, as far as the sun, windows and rotation allow. */
  candidates: string[];
}

export interface Advice {
  source: 'claude' | 'builtin';
  summary: string;
  /** Plants of each picked crop. */
  quantities: Record<string, { plants: number; reason: string }>;
  /** Crops for the space left, best first. */
  suggestions: Wanted[];
  /** Why this isn't Claude's answer, when it isn't. */
  note?: string;
}

export class AdviceError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

const SOILS: SoilType[] = ['sand', 'sandy-loam', 'loam', 'clay-loam', 'clay', 'raised-mix'];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clampHousehold = (n: unknown) => Math.round(clamp(Number.isFinite(Number(n)) ? Number(n) : 2, 1, 12));

export function buildAdviceRequest(beds: FillBed[], picks: { plantId: string; fixed?: number }[], o: FillOptions, household: number, today: Date): AdviceRequest {
  const real = picks.filter((p) => PLANT_BY_ID[p.plantId]);
  return {
    season: o.season,
    household: clampHousehold(household),
    today: isoDate(today),
    frost: { last: o.site.lastFrost, first: o.site.firstFrost },
    beds: beds.map((fb) => {
      const w = Math.round(fb.bed.widthFt);
      const h = Math.round(fb.bed.lengthFt);
      let sum = 0;
      let n = 0;
      if (fb.sunAt) for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) (sum += fb.sunAt(c, r)), n++;
      return { w, h, free: emptySquares(fb.bed, o.season), ...(n ? { sun: +(sum / n).toFixed(1) } : {}), soil: fb.bed.soil };
    }),
    picks: real.map((p) => ({ id: p.plantId, ...(p.fixed ? { fixed: Math.round(p.fixed) } : {}) })),
    candidates: fillCandidates(beds, o, real.map((p) => p.plantId)),
  };
}

const MD = /^\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, lo: number, hi: number, what: string) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new AdviceError(`Bad ${what}`, 400);
  return Math.round(n);
};

/** A request from the page, checked field by field (the server never trusts its shape). */
export function sanitizeAdviceRequest(x: unknown): AdviceRequest {
  const r = x as Record<string, any> | null;
  if (!r || typeof r !== 'object') throw new AdviceError('Missing request', 400);
  if (!Array.isArray(r.beds) || !r.beds.length || r.beds.length > 40) throw new AdviceError('Bad beds', 400);
  if (!Array.isArray(r.picks) || !r.picks.length || r.picks.length > 60) throw new AdviceError('Pick at least one crop', 400);
  if (!Array.isArray(r.candidates) || r.candidates.length > 120) throw new AdviceError('Bad candidates', 400);
  if (typeof r.frost?.last !== 'string' || !MD.test(r.frost.last) || typeof r.frost?.first !== 'string' || !MD.test(r.frost.first)) throw new AdviceError('Bad frost dates', 400);
  if (typeof r.today !== 'string' || !ISO.test(r.today)) throw new AdviceError('Bad date', 400);
  const seen = new Set<string>();
  const picks: AdviceRequest['picks'] = [];
  for (const p of r.picks) {
    if (typeof p?.id !== 'string' || !PLANT_BY_ID[p.id] || seen.has(p.id)) continue;
    seen.add(p.id);
    picks.push({ id: p.id, ...(p.fixed ? { fixed: int(p.fixed, 1, 500, 'quantity') } : {}) });
  }
  if (!picks.length) throw new AdviceError('Pick at least one crop', 400);
  return {
    season: int(r.season, 1990, 2200, 'season'),
    household: clampHousehold(r.household),
    today: r.today,
    frost: { last: r.frost.last, first: r.frost.first },
    beds: r.beds.map((b: any) => ({
      w: int(b?.w, 1, 20, 'bed width'),
      h: int(b?.h, 1, 40, 'bed length'),
      free: int(b?.free, 0, 800, 'free squares'),
      ...(b?.sun != null ? { sun: clamp(Number(b.sun) || 0, 0, 16) } : {}),
      soil: SOILS.includes(b?.soil) ? b.soil : 'loam',
    })),
    picks,
    candidates: [...new Set((r.candidates as unknown[]).filter((id): id is string => typeof id === 'string' && !!PLANT_BY_ID[id] && !seen.has(id)))],
  };
}

const freeIn = (req: AdviceRequest) => req.beds.reduce((n, b) => n + b.free, 0);
/** The most plants of a crop the beds could hold, at least one. */
const maxPlants = (p: PlantType, free: number) => Math.max(1, Math.floor(free / squaresPerPlant(p)));
const perUnit = (p: PlantType) => (p.span > 1 ? 1 : p.perSquare);

// ---------------------------------------------------------------------------------------------
// Built-in estimate

/** Pounds of a crop a person eats in a season, where it isn't the 4 lb that suits most crops. */
const LB_PER_PERSON: Record<string, number> = {
  tomato: 15, 'cherry-tomato': 6, potato: 10, onion: 10, garlic: 2.5, 'sweet-potato': 5, 'winter-squash': 6, pumpkin: 6,
  watermelon: 8, melon: 6, corn: 2, cucumber: 4, zucchini: 5, pepper: 4, eggplant: 4, cabbage: 6, lettuce: 6, 'leaf-lettuce': 3,
  carrot: 5, radish: 1.5, arugula: 1.5, spinach: 3, scallion: 1.5, turnip: 2, kohlrabi: 2, 'bok-choy': 2.5, pea: 1.5,
  okra: 2, tomatillo: 4, jalapeno: 2, cayenne: 0.5, habanero: 0.5, poblano: 2, 'banana-pepper': 2, peanut: 1,
  cowpea: 3, 'yardlong-bean': 3, amaranth: 2, fava: 3, edamame: 2, mizuna: 2, daikon: 4, 'ground-cherry': 1.5, 'bitter-melon': 2,
  'sour-gherkin': 2, 'garden-huckleberry': 2,
};
/** Herbs and garnish: one square is plenty (two for a big household). */
const SMALL = new Set(['basil', 'parsley', 'cilantro', 'dill', 'chive', 'mint', 'thyme', 'sage', 'oregano', 'rosemary', 'lavender', 'bay', 'marigold', 'nasturtium', 'sunflower', 'strawberry']);

export function baselinePlants(plant: PlantType, household: number): number {
  if (SMALL.has(plant.id)) return perUnit(plant) * (household >= 5 ? 2 : 1);
  const perPlantLb = plant.yieldLbPerSqFt * (plant.span > 1 ? plant.span * plant.span : 1 / plant.perSquare);
  const lb = (LB_PER_PERSON[plant.id] ?? 4) * household;
  return Math.max(perUnit(plant), Math.round(lb / Math.max(0.01, perPlantLb)));
}

export function baselineAdvice(req: AdviceRequest, note?: string): Advice {
  const quantities: Advice['quantities'] = {};
  for (const p of req.picks) {
    const plant = PLANT_BY_ID[p.id];
    quantities[p.id] = p.fixed ? { plants: p.fixed, reason: 'The number you chose' } : { plants: baselinePlants(plant, req.household), reason: `Rough amount for ${req.household} ${req.household === 1 ? 'person' : 'people'}` };
  }
  return { source: 'builtin', summary: '', quantities, suggestions: [], note };
}

// ---------------------------------------------------------------------------------------------
// Asking Claude

export const ADVICE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    quantities: {
      type: 'array',
      items: { type: 'object', properties: { id: { type: 'string' }, plants: { type: 'integer', minimum: 1 }, reason: { type: 'string' } }, required: ['id', 'plants', 'reason'], additionalProperties: false },
    },
    suggestions: {
      type: 'array',
      items: { type: 'object', properties: { id: { type: 'string' }, plants: { type: 'integer', minimum: 1 }, reason: { type: 'string' } }, required: ['id', 'plants', 'reason'], additionalProperties: false },
    },
  },
  required: ['summary', 'quantities', 'suggestions'],
  additionalProperties: false,
} as const;

const SYSTEM = `You are a practical vegetable-garden planner inside a square-foot-gardening app. You answer only with JSON that matches the schema.

You are given the gardener's household size, the beds' empty squares and sun, the crops they picked, and a list of other crops that could fill what is left.

1. quantities — for EVERY picked crop, how many plants to grow this season. Think like an experienced gardener feeding that household: how much people actually eat fresh, how long the crop keeps producing, whether it is normally grown in successions (then count one sowing), and typical yield per plant. One family rarely needs twenty zucchini or forty radishes. A crop the gardener fixed ("fixed") keeps their number; still give a short reason.
2. suggestions — other crops, chosen ONLY from "candidates", for the squares the picks leave empty. Best first, at most 12. Prefer crops that suit this sun and season, grow well beside the picks, belong to a different plant family than most of the picks, and that a household would actually use. Give plants for each.

Budget squares honestly: each crop lists squaresPerPlant. The picks' squares must not exceed the beds' total empty squares, and should leave room for suggestions unless the picks genuinely need it. Reasons are one short plain sentence (under 110 characters). The summary is two sentences at most. Use only the ids you were given.`;

const round = (n: number, d = 1) => +n.toFixed(d);
function facts(p: PlantType) {
  const perPlantLb = p.yieldLbPerSqFt * (p.span > 1 ? p.span * p.span : 1 / p.perSquare);
  return {
    id: p.id, name: p.name, family: p.family, squaresPerPlant: round(squaresPerPlant(p), 2), typicalLbPerPlant: round(perPlantLb, 2),
    daysToMaturity: p.daysToMaturity, harvestWindowDays: p.harvestDays, heightFt: p.heightFt, sun: p.sun, season: p.season,
    ...(p.successionDays ? { successionEveryDays: p.successionDays } : {}),
  };
}

export function buildPrompt(req: AdviceRequest): { system: string; user: string } {
  const user = {
    season: req.season,
    today: req.today,
    household: req.household,
    lastSpringFrost: req.frost.last,
    firstFallFrost: req.frost.first,
    totalEmptySquares: freeIn(req),
    beds: req.beds.map((b, i) => ({ bed: i + 1, size: `${b.w}x${b.h} ft`, emptySquares: b.free, ...(b.sun != null ? { avgDirectSunHours: b.sun } : {}), soil: b.soil })),
    picks: req.picks.map((p) => ({ ...facts(PLANT_BY_ID[p.id]), ...(p.fixed ? { fixed: p.fixed } : {}) })),
    candidates: req.candidates.map((id) => facts(PLANT_BY_ID[id])),
  };
  return { system: SYSTEM, user: JSON.stringify(user) };
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Claude's answer, reduced to what is safe and sensible; anything else is dropped or replaced by the built-in estimate. */
export function parseAdvice(raw: unknown, req: AdviceRequest): Advice {
  const r = raw as Record<string, any> | null;
  if (!r || typeof r !== 'object' || (!Array.isArray(r.quantities) && !Array.isArray(r.suggestions))) throw new AdviceError('Claude’s answer wasn’t in the expected form');
  const free = freeIn(req);
  const quantities: Advice['quantities'] = {};
  const base = baselineAdvice(req).quantities;
  const said = new Map<string, any>();
  for (const q of Array.isArray(r.quantities) ? r.quantities : []) if (typeof q?.id === 'string' && !said.has(q.id)) said.set(q.id, q);
  let filled = 0;
  for (const p of req.picks) {
    const plant = PLANT_BY_ID[p.id];
    const q = said.get(p.id);
    const n = Math.round(Number(q?.plants));
    if (p.fixed) quantities[p.id] = { plants: p.fixed, reason: text(q?.reason, 160) || 'The number you chose' };
    else if (q && Number.isFinite(n) && n >= 1) quantities[p.id] = { plants: Math.min(n, maxPlants(plant, free)), reason: text(q.reason, 160) };
    else {
      quantities[p.id] = { ...base[p.id], reason: 'Claude didn’t say; rough built-in estimate' };
      filled++;
    }
  }
  const picked = new Set(req.picks.map((p) => p.id));
  const ok = new Set(req.candidates);
  const suggestions: Wanted[] = [];
  for (const s of Array.isArray(r.suggestions) ? r.suggestions : []) {
    const id = s?.id;
    if (typeof id !== 'string' || !ok.has(id) || picked.has(id) || suggestions.some((x) => x.plantId === id)) continue;
    const n = Math.round(Number(s.plants));
    suggestions.push({ plantId: id, plants: Number.isFinite(n) && n >= 1 ? Math.min(n, maxPlants(PLANT_BY_ID[id], free)) : perUnit(PLANT_BY_ID[id]), reason: text(s.reason, 160) });
    if (suggestions.length >= 12) break;
  }
  return { source: 'claude', summary: text(r.summary, 400), quantities, suggestions, note: filled ? `Claude left out ${filled} crop${filled > 1 ? 's' : ''}; those use the built-in estimate.` : undefined };
}

// ---------------------------------------------------------------------------------------------
// From advice to what gets placed

export interface Quantities {
  picks: Wanted[];
  suggestions: Wanted[];
  /** Picks whose number was cut to fit the space. */
  trimmed: { plantId: string; from: number; to: number }[];
  /** Picks left out entirely: even one unit each wouldn't fit. */
  dropped: string[];
}

/**
 * The advice as crops to place, with the picks cut back to fit when together they want more squares than
 * the beds have. Numbers the gardener typed (`fixed`, or `overrides` from the review step) are never cut.
 */
export function quantitiesFor(advice: Advice, req: AdviceRequest, overrides: Record<string, number> = {}): Quantities {
  const free = freeIn(req);
  const items = req.picks.map((p) => {
    const plant = PLANT_BY_ID[p.id];
    const mine = overrides[p.id] ?? p.fixed;
    return { plant, plants: mine ?? advice.quantities[p.id]?.plants ?? baselinePlants(plant, req.household), fixed: mine != null, reason: advice.quantities[p.id]?.reason };
  });
  const need = () => items.reduce((n, i) => n + (i.plants > 0 ? squaresFor(i.plant, i.plants) : 0), 0);
  const trimmed: Quantities['trimmed'] = [];
  const dropped: string[] = [];
  const start = new Map(items.map((i) => [i.plant.id, i.plants]));
  if (need() > free) {
    const flex = items.filter((i) => !i.fixed);
    const fixedSq = items.filter((i) => i.fixed).reduce((n, i) => n + squaresFor(i.plant, i.plants), 0);
    const budget = Math.max(0, free - fixedSq);
    const flexSq = flex.reduce((n, i) => n + squaresFor(i.plant, i.plants), 0);
    if (flexSq > budget && flexSq > 0)
      for (const i of flex) i.plants = Math.max(perUnit(i.plant), Math.floor((i.plants * budget) / flexSq));
    // Rounding up to whole squares can still overshoot: shave the biggest, a unit at a time.
    for (let guard = 0; guard < 2000 && flex.reduce((n, i) => n + (i.plants > 0 ? squaresFor(i.plant, i.plants) : 0), 0) > budget; guard++) {
      const big = flex.filter((i) => i.plants > perUnit(i.plant)).sort((a, b) => squaresFor(b.plant, b.plants) - squaresFor(a.plant, a.plants))[0];
      if (big) big.plants -= perUnit(big.plant);
      else {
        // Everything is down to one unit: drop from the end of the list.
        const last = [...flex].reverse().find((i) => i.plants > 0);
        if (!last) break;
        last.plants = 0;
      }
    }
  }
  for (const i of items) {
    const was = start.get(i.plant.id)!;
    if (i.plants <= 0) dropped.push(i.plant.id);
    else if (i.plants < was) trimmed.push({ plantId: i.plant.id, from: was, to: i.plants });
  }
  const used = items.reduce((n, i) => n + (i.plants > 0 ? squaresFor(i.plant, i.plants) : 0), 0);
  // Suggestions only get what the picks leave.
  let room = Math.max(0, free - used);
  const suggestions: Wanted[] = [];
  for (const s of advice.suggestions) {
    const plant = PLANT_BY_ID[s.plantId];
    if (!plant || room <= 0) break;
    suggestions.push(s);
    room -= squaresFor(plant, s.plants);
  }
  return { picks: items.filter((i) => i.plants > 0).map((i) => ({ plantId: i.plant.id, plants: i.plants, reason: i.reason })), suggestions, trimmed, dropped };
}
