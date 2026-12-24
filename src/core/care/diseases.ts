// Fungal and bacterial diseases, driven by hourly humidity, leaf wetness and temperature.
import { type RiskItem, activeCrops } from './risk.ts';
import type { Garden, HourlyWeather } from '../model/types.ts';
import { PLANT_BY_ID } from '../crops/plants.ts';
import { addDays, isoDate, parseIso } from '../shared/util.ts';
import { lastTreatment } from '../planning/journal.ts';
import { stageAt } from '../crops/stages.ts';

interface DayWet {
  date: string;
  minC: number;
  maxC: number;
  humidHours: number; // RH ≥ 90%
  wetHours: number; // RH ≥ 90% or measurable rain
  wetMeanC: number;
  meanRh: number;
  rainMm: number;
}

export function wetnessByDay(h: HourlyWeather): DayWet[] {
  const by = new Map<string, number[]>();
  h.time.forEach((t, i) => {
    const d = t.slice(0, 10);
    if (!by.has(d)) by.set(d, []);
    by.get(d)!.push(i);
  });
  const out: DayWet[] = [];
  for (const [date, idx] of by) {
    if (idx.length < 20) continue;
    let humid = 0;
    let wet = 0;
    let wetT = 0;
    let rh = 0;
    let rain = 0;
    let minC = Infinity;
    let maxC = -Infinity;
    for (const i of idx) {
      const T = h.tempC[i];
      const R = h.rh[i];
      const P = h.precipMm[i] ?? 0;
      if (T == null || R == null) continue;
      minC = Math.min(minC, T);
      maxC = Math.max(maxC, T);
      rh += R;
      rain += P;
      if (R >= 90) humid++;
      if (R >= 90 || P >= 0.1) {
        wet++;
        wetT += T;
      }
    }
    out.push({ date, minC, maxC, humidHours: humid, wetHours: wet, wetMeanC: wet ? wetT / wet : NaN, meanRh: rh / idx.length, rainMm: rain });
  }
  return out;
}

/** TOMCAST disease severity value (0–4) from leaf-wetness hours and mean temperature during wetness. */
export function tomcastDsv(wetHours: number, meanC: number): number {
  if (!wetHours || !Number.isFinite(meanC) || meanC < 13 || meanC > 29) return 0;
  const T = Math.round(meanC);
  const steps = T <= 17 ? [6, 15, 20, Infinity] : T <= 20 ? [3, 8, 15, 22] : T <= 25 ? [2, 5, 12, 20] : [3, 8, 15, 22];
  let dsv = 0;
  for (const s of steps) if (wetHours > s) dsv++;
  return Math.min(dsv, T <= 17 ? 3 : 4);
}

/** Late blight "Hutton period": two consecutive days with min ≥ 10°C and ≥ 6 h of RH ≥ 90%. */
export function huttonDays(days: DayWet[]): string[] {
  const crit = days.map((d) => d.minC >= 10 && d.humidHours >= 6);
  const out: string[] = [];
  for (let i = 1; i < days.length; i++) if (crit[i] && crit[i - 1]) out.push(days[i].date);
  return out;
}

export function diseaseRisks(garden: Garden, hourly: HourlyWeather | undefined, today: string): RiskItem[] {
  if (!hourly) return [];
  const crops = activeCrops(garden, parseIso(today));
  const days = wetnessByDay(hourly);
  const past7 = isoDate(addDays(parseIso(today), -7));
  const next7 = isoDate(addDays(parseIso(today), 7));
  const recent = days.filter((d) => d.date >= past7 && d.date <= next7);
  const out: RiskItem[] = [];
  const has = (ids: string[]) => ids.filter((i) => crops.has(i));

  const lbHosts = has(['tomato', 'cherry-tomato', 'potato']);
  if (lbHosts.length) {
    const periods = huttonDays(recent);
    const future = periods.filter((d) => d >= today);
    out.push({
      id: 'late-blight', kind: 'disease', name: 'Late blight', icon: '🍂', crops: lbHosts,
      level: periods.length ? 'high' : recent.filter((d) => d.minC >= 10 && d.humidHours >= 6).length ? 'watch' : 'low',
      headline: periods.length
        ? `${periods.length} high-risk day${periods.length > 1 ? 's' : ''} (Hutton criteria) ${future.length ? `incl. ${future[0]} forecast` : 'in the past week'}`
        : 'No blight-favourable warm, humid spells this fortnight',
      action: periods.length
        ? 'Inspect tomato/potato leaves for greasy grey-green blotches with white fuzz underneath; remove and bag affected plants. Protectant copper or chlorothalonil only works before infection.'
        : 'Water at the soil, not the leaves, and keep good airflow.',
      detail: 'Two consecutive days with minimum ≥ 10 °C (50 °F) and at least 6 hours of humidity ≥ 90%.',
    });
  }

  const tcHosts = has(['tomato', 'cherry-tomato']);
  if (tcHosts.length) {
    const treated = lastTreatment(garden, tcHosts);
    const planted = garden.beds.flatMap((b) => b.plantings).filter((p) => tcHosts.includes(p.plantId) && p.plantedOn && !p.removedOn).map((p) => p.plantedOn!).sort()[0];
    const from = [treated, planted, isoDate(addDays(parseIso(today), -21))].filter(Boolean).sort().pop()!;
    let acc = 0;
    let fc = 0;
    for (const d of days) {
      if (d.date < from || d.date > next7) continue;
      const v = tomcastDsv(d.wetHours, d.wetMeanC);
      if (d.date <= today) acc += v;
      else fc += v;
    }
    const total = acc + fc;
    out.push({
      id: 'tomcast', kind: 'disease', name: 'Early blight & Septoria leaf spot', icon: '🍅', crops: tcHosts,
      level: acc >= 15 ? 'high' : total >= 15 || acc >= 10 ? 'watch' : 'low',
      headline: `${acc} disease-severity values since ${from}${fc ? ` (+${fc} forecast)` : ''}; action threshold ≈ 15`,
      action: acc >= 15 || total >= 15
        ? 'Remove spotted lower leaves, mulch to stop soil splash, and apply a protectant (copper, chlorothalonil or Bacillus subtilis) if spots are spreading. Log the treatment to reset the count.'
        : 'Keep lower leaves pruned 12" off the soil and mulch.',
      detail: 'TOMCAST model: leaf-wetness hours × temperature → daily severity values (0–4).',
    });
  }

  const pmHosts = has(['cucumber', 'zucchini', 'winter-squash', 'melon', 'pumpkin', 'watermelon', 'butternut', 'yellow-squash', 'bitter-melon', 'sour-gherkin']);
  if (pmHosts.length) {
    const fav = recent.filter((d) => (d.minC + d.maxC) / 2 >= 20 && (d.minC + d.maxC) / 2 <= 30 && d.meanRh >= 50 && d.rainMm < 2).length;
    out.push({
      id: 'powdery-mildew', kind: 'disease', name: 'Powdery mildew (cucurbits)', icon: '🤍', crops: pmHosts,
      level: fav >= 8 ? 'high' : fav >= 4 ? 'watch' : 'low',
      headline: `${fav} of ${recent.length} days warm, humid and dry-leafed — conditions it loves`,
      action: fav >= 4
        ? 'Check leaf tops for white powdery spots; remove the worst leaves and spray potassium bicarbonate, sulfur (not above 90 °F) or diluted milk early. Resistant varieties help next year.'
        : 'Space plants for airflow; water at the base.',
    });
  }

  const dmHosts = has(['basil', 'cucumber', 'melon', 'watermelon', 'pumpkin', 'bitter-melon', 'sour-gherkin']);
  if (dmHosts.length) {
    const fav = recent.filter((d) => d.wetHours >= 6 && d.wetMeanC >= 12 && d.wetMeanC <= 23).length;
    out.push({
      id: 'downy-mildew', kind: 'disease', name: 'Downy mildew (basil, cucurbits)', icon: '💧', crops: dmHosts,
      level: fav >= 5 ? 'high' : fav >= 2 ? 'watch' : 'low',
      headline: `${fav} cool, wet nights/days with 6+ hours of leaf wetness this fortnight`,
      action: fav >= 2
        ? 'Look for yellowing between veins with grey-purple fuzz under leaves; pull infected basil immediately (it spreads by wind). Water in the morning only.'
        : 'Water early in the day so leaves dry before night.',
    });
  }

  // Blossom drop: tomatoes, peppers, eggplant, beans in flower.
  const flowering = new Set<string>();
  const td = parseIso(today);
  for (const b of garden.beds)
    for (const pl of b.plantings) {
      const p = PLANT_BY_ID[pl.plantId];
      if (!p || pl.removedOn || !['tomato', 'cherry-tomato', 'pepper', 'jalapeno', 'cayenne', 'habanero', 'poblano', 'banana-pepper', 'tomatillo', 'eggplant', 'bean', 'pole-bean'].includes(p.id)) continue;
      const st = stageAt(p, pl.plantedOn, pl.method, td);
      if (st.stage === 'mid' || st.stage === 'development') flowering.add(p.id);
    }
  if (flowering.size) {
    const bad = days.filter((d) => d.date >= today && d.date <= next7 && (d.minC < 13 || d.maxC > 32 || d.minC > 24));
    if (bad.length)
      out.push({
        id: 'blossom-drop', kind: 'weather', name: 'Blossom drop', icon: '🌼', crops: [...flowering],
        level: bad.length >= 3 ? 'watch' : 'low',
        headline: `${bad.length} forecast day${bad.length > 1 ? 's' : ''} with nights < 55 °F, nights > 75 °F or days > 90 °F`,
        action: 'Flowers set poorly in these temperatures — fruit set resumes when it moderates. Shade cloth in heat; keep watering even.',
      });
  }
  return out;
}
