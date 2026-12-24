// The outlook for a planned season: which pests and diseases its crops can expect, and when.
import { PESTS, cumulative } from './pests.ts';
import type { DailyWeather, Garden } from '../model/types.ts';
import { PLANT_BY_ID } from '../crops/plants.ts';
import { seasonToShow } from '../planning/occupancy.ts';

export interface ExpectedPest {
  id: string;
  name: string;
  icon: string;
  crops: string[];
  baseF: number;
  firstDd: number;
  firstLabel: string;
  /** Typical date `firstDd` is reached in `season` (from a reference year of daily weather), when available. */
  typicalDate?: string;
  events: { dd: number; label: string; typicalDate?: string }[];
  prevention: string;
}

export interface ExpectedDisease {
  id: string;
  name: string;
  icon: string;
  crops: string[];
  conditions: string;
  prevention: string;
}

export interface SeasonHealthGuide {
  season: number;
  crops: string[];
  pests: ExpectedPest[];
  diseases: ExpectedDisease[];
}

/**
 * What to expect for the planned season's crops (5.5): the pests and diseases that affect them,
 * their degree-day thresholds (with typical arrival dates when a reference year of weather is given)
 * and the preventative steps to take before they show up.
 */
export function plannedHealth(garden: Garden, today: Date, normals?: DailyWeather[]): SeasonHealthGuide {
  const season = seasonToShow(garden.site, today, garden.beds.flatMap((b) => b.plantings));
  const cropSet = new Set<string>();
  for (const b of garden.beds)
    for (const pl of b.plantings) {
      const p = PLANT_BY_ID[pl.plantId];
      if (!p || pl.removedOn) continue;
      if (pl.season === season || (p.perennial && pl.plantedOn)) cropSet.add(pl.plantId);
    }
  const crops = [...cropSet];
  const south = garden.site.lat < 0;
  const ordered = normals?.length
    ? [...normals].sort((a, b) => {
        const ka = a.date.slice(5);
        const kb = b.date.slice(5);
        const sa = south && ka < '07-01' ? `1-${ka}` : `0-${ka}`;
        const sb = south && kb < '07-01' ? `1-${kb}` : `0-${kb}`;
        return sa.localeCompare(sb);
      })
    : [];

  const pests: ExpectedPest[] = [];
  for (const m of PESTS) {
    const hosts = m.hosts.filter((h) => cropSet.has(h));
    if (!hosts.length) continue;
    const series = ordered.length ? cumulative(ordered, m.baseF) : [];
    const dateAt = (dd: number): string | undefined => {
      const hit = series.find((x) => x.dd >= dd);
      if (!hit) return undefined;
      const md = hit.date.slice(5);
      return `${south && md < '07-01' ? season + 1 : season}-${md}`;
    };
    const events = m.events.map((e) => ({ dd: e.dd, label: e.label, typicalDate: dateAt(e.dd) }));
    pests.push({
      id: m.id,
      name: m.name,
      icon: m.icon,
      crops: hosts,
      baseF: m.baseF,
      firstDd: m.events[0].dd,
      firstLabel: m.events[0].label,
      typicalDate: events[0].typicalDate,
      events,
      prevention: m.events[0].action,
    });
  }
  pests.sort((a, b) => (a.typicalDate && b.typicalDate ? a.typicalDate.localeCompare(b.typicalDate) : a.firstDd - b.firstDd));

  const has = (ids: string[]) => ids.filter((i) => cropSet.has(i));
  const diseases: ExpectedDisease[] = [];
  const lb = has(['tomato', 'cherry-tomato', 'potato']);
  if (lb.length)
    diseases.push({
      id: 'late-blight', name: 'Late blight', icon: '🍂', crops: lb,
      conditions: 'Two consecutive days with nights ≥ 50 °F (10 °C) and 6+ hours of humidity ≥ 90%.',
      prevention: 'Space plants for airflow, water at the soil rather than the leaves, and keep a protectant (copper) on hand before warm wet spells.',
    });
  const tc = has(['tomato', 'cherry-tomato']);
  if (tc.length)
    diseases.push({
      id: 'tomcast', name: 'Early blight & Septoria leaf spot', icon: '🍅', crops: tc,
      conditions: 'Warm leaf wetness (55–84 °F) accumulates daily severity values toward an action threshold of 15.',
      prevention: 'Mulch beds to stop soil splash, prune lower leaves 12" off the soil as plants grow, and rotate away from last year’s nightshades.',
    });
  const pm = has(['cucumber', 'zucchini', 'winter-squash', 'melon', 'pumpkin', 'watermelon', 'butternut', 'yellow-squash', 'bitter-melon', 'sour-gherkin']);
  if (pm.length)
    diseases.push({
      id: 'powdery-mildew', name: 'Powdery mildew (cucurbits)', icon: '🤍', crops: pm,
      conditions: 'Warm days (68–86 °F) with humid air (RH ≥ 50%) and dry leaves.',
      prevention: 'Give vines plenty of room and sun, water at the base, and scout upper leaf surfaces from mid-summer on.',
    });
  const dm = has(['basil', 'cucumber', 'melon', 'watermelon', 'pumpkin', 'bitter-melon', 'sour-gherkin']);
  if (dm.length)
    diseases.push({
      id: 'downy-mildew', name: 'Downy mildew (basil, cucurbits)', icon: '💧', crops: dm,
      conditions: 'Cool-to-mild nights and days (54–73 °F) with 6+ hours of wet leaves.',
      prevention: 'Water early in the morning so foliage dries before nightfall; choose resistant varieties where available.',
    });
  const bd = has(['tomato', 'cherry-tomato', 'pepper', 'jalapeno', 'cayenne', 'habanero', 'poblano', 'banana-pepper', 'tomatillo', 'eggplant', 'bean', 'pole-bean']);
  if (bd.length)
    diseases.push({
      id: 'blossom-drop', name: 'Blossom drop', icon: '🌼', crops: bd,
      conditions: 'Nights below 55 °F or above 75 °F, or afternoons above 90 °F while plants are flowering.',
      prevention: 'Keep soil moisture steady and use 30% shade cloth during summer heatwaves so flowers keep setting fruit.',
    });

  return { season, crops, pests, diseases };
}
