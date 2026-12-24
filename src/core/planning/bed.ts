// Square-foot bed helpers: placement checks and planting warnings (time-aware).
import type { Bed, BedPlanting, Site } from '../model/types.ts';
import { PLANT_BY_ID, type PlantType } from '../crops/plants.ts';
import { DEG } from '../shared/util.ts';
import { cellsOf, occupancyAt, plantingInterval } from './occupancy.ts';
import { rotationIssues } from './rotation.ts';
import { dirOnBed } from '../site/bedgeo.ts';

export function plantingCells(pl: BedPlanting, _plant?: PlantType): [number, number][] {
  return cellsOf(pl);
}

export function plantCount(pl: BedPlanting, plant: PlantType): number {
  return pl.count ?? (plant.span === 1 ? plant.perSquare : 1);
}

export interface Warning {
  plantingId?: string;
  level: 'good' | 'info' | 'warn' | 'bad';
  message: string;
  /** Warnings with the same group read as one line in a list (the same crop's squares, the same pair). */
  group?: string;
  /** Sun hours behind a sun warning, so a grouped line can show the range. */
  sun?: number;
}

export interface WarningLine {
  level: Warning['level'];
  message: string;
  /** Squares (plantings) the line covers. */
  count: number;
}

/** One line per crop or pair instead of one per square, worst first. */
export function warningLines(ws: Warning[]): WarningLine[] {
  const by = new Map<string, Warning[]>();
  for (const w of ws) {
    const k = w.group ?? `${w.level}|${w.message}`;
    const list = by.get(k);
    if (list) list.push(w);
    else by.set(k, [w]);
  }
  const rank = { bad: 0, warn: 1, info: 2, good: 3 } as const;
  return [...by.values()]
    .map((list) => {
      const w = list[0];
      let message = w.message;
      const suns = list.map((x) => x.sun).filter((s): s is number => s != null);
      if (suns.length > 1) {
        const lo = Math.min(...suns).toFixed(1);
        const hi = Math.max(...suns).toFixed(1);
        message = message.replace(/~[\d.]+h/, lo === hi ? `~${lo}h` : `${lo}–${hi}h`);
      }
      return { level: w.level, message, count: new Set(list.map((x) => x.plantingId ?? x.message)).size };
    })
    .sort((a, b) => rank[a.level] - rank[b.level]);
}

/** Unit vector (map coords) pointing toward the pole the sun never shines from (north in the northern hemisphere). */
export function shadowDirection(site: Site): [number, number] {
  const b = (site.northDeg + (site.lat >= 0 ? 0 : 180)) * DEG;
  return [Math.sin(b), -Math.cos(b)];
}

const activeTogether = (a: BedPlanting, b: BedPlanting, site: Site) => {
  const x = plantingInterval(a, site);
  const y = plantingInterval(b, site);
  return x.start < y.end && y.start < x.end;
};

/** Plantings whose squares no longer fit inside the bed (e.g. after the bed was made smaller). */
export function plantingsOutside(bed: Bed): BedPlanting[] {
  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  return bed.plantings.filter((pl) => PLANT_BY_ID[pl.plantId] && cellsOf(pl).some(([c, r]) => c < 0 || r < 0 || c >= w || r >= h));
}

/**
 * Checks for a season's plantings: plantings that no longer fit the bed, companions that grow side by
 * side at the same time, squares too shady for the crop, tall crops shading sun-lovers, crop rotation, and
 * crops this version of Jardin has no data for.
 */
export function bedWarnings(bed: Bed, site: Site, sunAt?: (col: number, row: number) => number, season?: number): Warning[] {
  const out: Warning[] = [];
  const list = bed.plantings.filter((p) => PLANT_BY_ID[p.plantId] && (season == null || p.season === season));
  // Which way shadows fall across the bed's grid (it's drawn unturned).
  const [sx, sy] = dirOnBed(bed, shadowDirection(site));
  const outside = plantingsOutside(bed).filter((p) => season == null || p.season === season);
  if (outside.length) {
    const names = [...new Set(outside.map((p) => PLANT_BY_ID[p.plantId].name))].join(', ');
    out.push({ level: 'bad', group: 'outside', message: `${outside.length} planting${outside.length > 1 ? 's' : ''} (${names}) fall outside the ${Math.round(bed.widthFt)}×${Math.round(bed.lengthFt)} ft bed — make it bigger again or remove them under Bed details` });
  }

  for (const pl of list) {
    const plant = PLANT_BY_ID[pl.plantId];
    const cells = cellsOf(pl);

    for (const other of list) {
      if (other.id <= pl.id) continue;
      const op = PLANT_BY_ID[other.plantId];
      if (cells.some(([c, r]) => cellsOf(other).some(([c2, r2]) => c === c2 && r === r2)) && activeTogether(pl, other, site))
        out.push({ plantingId: pl.id, level: 'bad', group: `overlap|${[plant.id, op.id].sort().join('|')}`, message: `${plant.name} and ${op.name} overlap in the same squares — move one of their dates` });
      if (!plant.avoid.includes(op.id) && !op.avoid.includes(plant.id)) continue;
      if (neighbours(pl, other) && activeTogether(pl, other, site))
        out.push({ plantingId: pl.id, level: 'warn', group: `pair|${[plant.id, op.id].sort().join('|')}`, message: `${plant.name} and ${op.name} are poor companions side by side` });
    }

    if (sunAt) {
      const sun = cells.reduce((s, [c, r]) => s + sunAt(c, r), 0) / cells.length;
      if (sun < plant.minSunHours)
        out.push({ plantingId: pl.id, level: 'bad', group: `sun-low|${plant.id}`, sun, message: `${plant.name} needs ${plant.minSunHours}h+ sun; gets ~${sun.toFixed(1)}h here` });
      else if (sun < plant.idealSunHours - 1)
        out.push({ plantingId: pl.id, level: 'info', group: `sun-ok|${plant.id}`, sun, message: `${plant.name} would prefer ${plant.idealSunHours}h of sun; gets ~${sun.toFixed(1)}h` });
    }

    if (plant.heightFt >= 4) {
      const shaded = new Set<string>();
      for (const other of list) {
        if (other.id === pl.id) continue;
        const op = PLANT_BY_ID[other.plantId];
        if (op.heightFt >= plant.heightFt * 0.6 || op.sun === 'shade' || !activeTogether(pl, other, site)) continue;
        const dx = other.col - pl.col;
        const dy = other.row - pl.row;
        const dist = Math.hypot(dx, dy);
        if (dist === 0 || dist > 3) continue;
        if ((dx * sx + dy * sy) / dist > 0.7) shaded.add(op.name);
      }
      if (shaded.size)
        out.push({ plantingId: pl.id, level: 'warn', group: `tall|${plant.id}|${[...shaded].sort().join(',')}`, message: `Tall ${plant.name} will shade ${[...shaded].join(', ')} — move it to the ${site.lat >= 0 ? 'north' : 'south'} edge` });
    }
  }
  const unknown = bed.plantings.filter((p) => !PLANT_BY_ID[p.plantId] && (season == null || p.season === season));
  for (const pl of unknown)
    out.push({ plantingId: pl.id, level: 'info', group: `unknown|${pl.plantId}`, message: `“${pl.plantId}” isn’t a crop this version of Jardin knows — it’s kept in the garden, but left off the grid and out of the numbers` });
  for (const r of rotationIssues(bed, site, season)) out.push({ plantingId: r.plantingId, level: r.level, message: r.message });
  return out;
}

const neighbours = (a: BedPlanting, b: BedPlanting) =>
  cellsOf(a).some(([c, r]) => cellsOf(b).some(([c2, r2]) => Math.abs(c - c2) <= 1 && Math.abs(r - r2) <= 1));

/** Crops that do each other good and grow side by side at the same time. Never a problem, so kept apart from the warnings. */
export function goodCompany(bed: Bed, site: Site, season?: number): Warning[] {
  const list = bed.plantings.filter((p) => PLANT_BY_ID[p.plantId] && (season == null || p.season === season));
  const out: Warning[] = [];
  list.forEach((a, i) => {
    const pa = PLANT_BY_ID[a.plantId];
    for (const b of list.slice(i + 1)) {
      const pb = PLANT_BY_ID[b.plantId];
      if (!pa.companions.includes(pb.id) && !pb.companions.includes(pa.id)) continue;
      if (neighbours(a, b) && activeTogether(a, b, site))
        out.push({ plantingId: a.id, level: 'good', group: `good|${[pa.id, pb.id].sort().join('|')}`, message: `${pa.name} and ${pb.name} grow well side by side` });
    }
  });
  return out;
}

export function bedSummary(bed: Bed, site: Site, season: number, date: Date) {
  const counts = new Map<string, number>();
  for (const pl of bed.plantings) {
    const plant = PLANT_BY_ID[pl.plantId];
    if (!plant || pl.season !== season) continue;
    counts.set(plant.id, (counts.get(plant.id) ?? 0) + plantCount(pl, plant));
  }
  const occ = occupancyAt(bed, site, date);
  const used = occ.filter(Boolean).length;
  const area = Math.round(bed.widthFt) * Math.round(bed.lengthFt);
  let expectedLb = 0;
  for (const pl of bed.plantings) {
    const plant = PLANT_BY_ID[pl.plantId];
    if (plant && pl.season === season) expectedLb += plant.yieldLbPerSqFt * plant.span * plant.span;
  }
  return { area, used, free: area - used, counts, expectedLb };
}
