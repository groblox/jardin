// The daily agenda: everything the garden needs from you today, ranked.
// Shared by the Today view and the Home Assistant daily digest.
import type { Garden, IrrigationEvent, WeatherBundle } from '../model/types.ts';
import { PLANT_BY_ID } from '../crops/plants.ts';
import { evaluateBed } from '../water/balance.ts';
import { gardenTasks, type Task } from '../planning/tasks.ts';
import { planningYear, plantNow } from '../planning/schedule.ts';
import { seasonOfDate } from '../planning/occupancy.ts';
import { simulateGrowth, frostThresholdC } from '../crops/growth.ts';
import { diseaseRisks } from '../care/diseases.ts';
import { pestRisks, type SeasonDays } from '../care/pests.ts';
import { type RiskItem } from '../care/risk.ts';
import { soilAdvice } from '../crops/soil.ts';
import { addDays, cToF, fmtDate, isoDate, mmToIn, parseIso } from '../shared/util.ts';
import { drySensors } from '../water/sensors.ts';
import { plantingProbeAlerts, type SoilProbe } from '../water/soilprobes.ts';
import { cellsFor, germText, hardenOffText, plantOutCheck, SOW_INDOORS_HOW, startsIndoors, weeksOld } from '../planning/seedstart.ts';
import { plantCount } from '../planning/bed.ts';
import { plantingInterval } from '../planning/occupancy.ts';
import type { JournalKind } from '../model/types.ts';

export type AgendaCategory = 'frost' | 'heat' | 'water' | 'task' | 'harvest' | 'pest' | 'disease' | 'soil' | 'plan';

export interface AgendaItem {
  id: string;
  /** 0 = urgent (act today), 1 = today, 2 = this week, 3 = when you can */
  priority: 0 | 1 | 2 | 3;
  category: AgendaCategory;
  icon: string;
  /** The crop this item is about, when there is one (UI shows its picture). */
  plantId?: string;
  title: string;
  detail?: string;
  bedId?: string;
  plantingIds?: string[];
  /** Suggested one-tap action for the UI. */
  action?:
    | { kind: 'water'; bedId: string; minutes: number }
    | { kind: 'planted'; plantingIds: string[] }
    | { kind: 'sown-indoors'; plantingIds: string[] }
    | { kind: 'harvest'; plantingId: string; bedId: string }
    | { kind: 'log'; text: string; plantId?: string; bedId?: string; journalKind: JournalKind };
}

export interface AgendaInput {
  garden: Garden;
  weather: WeatherBundle;
  season?: SeasonDays;
  events: IrrigationEvent[];
  readings: Record<string, number | null | undefined>;
  activeRuns?: string[];
  /** Latest values of linked HA sensors, by entity id. */
  sensorValues?: Record<string, number | null | undefined>;
  /** Discovered soil probes, for their #numbers in the alerts. */
  soilProbes?: SoilProbe[];
}

/**
 * Seasons whose jobs can fall due around now: the one in the ground, the one being planned, and
 * next year's once it has a plan (its seed starting can come up before this year's first frost,
 * while the planning year is still the current one).
 */
export function agendaSeasons(garden: Garden, today: Date): number[] {
  const cur = seasonOfDate(garden.site, today);
  const years = new Set([cur, planningYear(garden.site, today)]);
  if (garden.beds.some((b) => b.plantings.some((p) => p.season === cur + 1))) years.add(cur + 1);
  return [...years];
}

/** Pest and disease items for today's agenda (before Done / Snooze / Not-this-year marks). */
export function agendaRiskItems(garden: Garden, weather: WeatherBundle, season?: SeasonDays): AgendaItem[] {
  const todayIso = weather.today;
  const risks: RiskItem[] = [...(season ? pestRisks(garden, season) : []), ...diseaseRisks(garden, weather.hourly, todayIso)];
  const out: AgendaItem[] = [];
  for (const r of risks) {
    if (r.level === 'low') continue;
    out.push({
      id: `risk-${r.id}`, priority: r.level === 'high' ? 1 : 2, category: r.kind === 'pest' ? 'pest' : 'disease', icon: r.icon,
      title: `${r.name}: ${r.headline}`,
      detail: `${r.action} (${r.crops.map((c) => PLANT_BY_ID[c]?.name ?? c).join(', ')})`,
    });
  }
  return out;
}

export function buildAgenda({ garden, weather, season, events, readings, activeRuns = [], sensorValues = {}, soilProbes }: AgendaInput): AgendaItem[] {
  const items: AgendaItem[] = [];
  // A probe sitting in a planting names the crop. It is also the more specific alert, so it stands in for a linked sensor's on the same probe.
  const probeAlerts = plantingProbeAlerts(garden, sensorValues, soilProbes, weather.today);
  const covered = new Set(probeAlerts.map((a) => a.entityId));
  for (const a of probeAlerts)
    items.push({
      id: `dry-planting-${a.plantingId}`, priority: 1, category: 'water', icon: '🪴', plantId: a.plantId, bedId: a.bedId, plantingIds: [a.plantingId],
      title: `Water ${a.plantName} (${a.bedName} · Sensor ${a.label} — ${Math.round(a.value)}%)`,
      detail: `Sensor ${a.label} reads ${Math.round(a.value)}%, below the ${a.dryBelow}% dry level.`,
    });
  for (const a of drySensors(garden, sensorValues)) {
    if (garden.sensors?.some((s) => s.id === a.sensorId && s.moisture && covered.has(s.moisture))) continue;
    items.push({ id: `dry-${a.sensorId}`, priority: 1, category: 'water', icon: '🪴', title: `${a.name}: soil is dry (${Math.round(a.value)}%)`, detail: `Below your ${a.dryBelow}% alert level, so it's time to water.` });
  }
  const todayIso = weather.today;
  const today = parseIso(todayIso);
  const cur = seasonOfDate(garden.site, today);
  const live = garden.beds.flatMap((b) => b.plantings.map((pl) => ({ bed: b, pl, plant: PLANT_BY_ID[pl.plantId] }))).filter((x) => x.plant && x.pl.plantedOn && !x.pl.removedOn && x.pl.plantedOn <= todayIso);

  // --- Frost & heat (next 48 h)
  const soon = weather.daily.filter((d) => d.date >= todayIso).slice(0, 2);
  for (const d of soon) {
    const atRisk = live.filter((x) => d.tMinC <= frostThresholdC(x.plant) + 1 && !x.plant.perennial);
    if (!atRisk.length) continue;
    const names = [...new Set(atRisk.map((x) => x.plant.name))];
    const when = d.date === todayIso ? 'tonight' : 'tomorrow night';
    items.push({
      id: `frost-${d.date}`, priority: 0, category: 'frost', icon: '🥶',
      title: `Frost risk ${when} — low ${cToF(d.tMinC).toFixed(0)}°F`,
      detail: `Cover or harvest: ${names.join(', ')}. Row cover or old sheets over hoops, weighted down; water the soil in the afternoon (moist soil holds heat). Remove covers in the morning.`,
    });
    break;
  }
  const hot = weather.daily.filter((d) => d.date >= todayIso).slice(0, 3).find((d) => d.tMaxC >= 32);
  if (hot) {
    const bolters = [...new Set(live.filter((x) => x.plant.boltsInHeat).map((x) => x.plant.name))];
    items.push({
      id: `heat-${hot.date}`, priority: bolters.length ? 1 : 2, category: 'heat', icon: '🥵',
      title: `Heat ${hot.date === todayIso ? 'today' : fmtDate(hot.date, { weekday: 'long' })} — high ${cToF(hot.tMaxC).toFixed(0)}°F`,
      detail: `${bolters.length ? `Shade-cloth ${bolters.join(', ')} to slow bolting. ` : ''}Water deeply in the early morning; mulch keeps roots cool. Harvest leafy greens before the heat.`,
    });
  }

  // --- Watering
  for (const bed of garden.beds) {
    if (bed.irrigation.mode === 'off') continue;
    if (!bed.plantings.some((p) => p.plantedOn && !p.removedOn)) continue;
    const ev = evaluateBed(bed, weather, events, readings[bed.id]);
    const r = ev.rec;
    if (activeRuns.includes(bed.id)) {
      items.push({ id: `water-${bed.id}`, priority: 3, category: 'water', icon: '💧', bedId: bed.id, title: `${bed.name} is being watered now` });
    } else if (r.action === 'water-now') {
      const auto = bed.irrigation.mode === 'auto' && bed.irrigation.valveEntity;
      items.push({
        id: `water-${bed.id}`, priority: 1, category: 'water', icon: '💧', bedId: bed.id,
        title: `Water ${bed.name}: ${mmToIn(r.depthMm).toFixed(2)}" (${r.gallons.toFixed(1)} gal${bed.irrigation.valveEntity ? `, ${r.minutes.toFixed(0)} min` : ''})`,
        detail: `${r.message}${ev.sensorFraction != null ? ` · sensor says ${Math.round(ev.sensorFraction * 100)}% of available water left` : ''}${auto ? ' · automatic watering will handle this in its window' : ''}`,
        action: bed.irrigation.valveEntity ? { kind: 'water', bedId: bed.id, minutes: Math.max(1, Math.round(r.minutes)) } : undefined,
      });
    } else if (r.action === 'rain-expected') {
      items.push({ id: `water-${bed.id}`, priority: 3, category: 'water', icon: '🌧️', bedId: bed.id, title: `${bed.name}: skip watering, rain is coming`, detail: r.message });
    } else if (r.action === 'water-soon' && r.date && r.date <= isoDate(addDays(today, 2))) {
      items.push({ id: `water-${bed.id}`, priority: 2, category: 'water', icon: '💧', bedId: bed.id, title: `${bed.name} will need water ${fmtDate(r.date, { weekday: 'long' })}`, detail: `About ${mmToIn(r.depthMm).toFixed(2)}" (${r.gallons.toFixed(1)} gal).` });
    }
  }

  // --- Harvest-ready (weather-adjusted)
  const lastFrostThisYear = parseIso(`${today.getFullYear()}-${garden.site.lastFrost}`);
  const firstFrostThisYear = parseIso(`${today.getFullYear()}-${garden.site.firstFrost}`);
  const inSeason = garden.site.lat >= 0 ? today >= lastFrostThisYear && today <= firstFrostThisYear : today >= lastFrostThisYear || today <= firstFrostThisYear;
  for (const x of live) {
    if (x.plant.yieldLbPerSqFt === 0) continue;
    if (x.plant.perennial) {
      // Perennials: a gentle reminder during the growing season only, never "overdue".
      if (inSeason && x.pl.plantedOn! <= isoDate(addDays(today, -x.plant.daysToMaturity)))
        items.push({ id: `harvest-${x.pl.id}`, priority: 3, category: 'harvest', icon: x.plant.icon, plantId: x.plant.id, bedId: x.bed.id, plantingIds: [x.pl.id], title: `Harvest ${x.plant.name} in ${x.bed.name} as needed`, action: { kind: 'harvest', plantingId: x.pl.id, bedId: x.bed.id } });
      continue;
    }
    const g = simulateGrowth(x.pl, weather.daily, { today: todayIso, sunHours: x.bed.analysis?.sunHours });
    if (!g || !g.maturityDate || g.maturityDate > todayIso) continue;
    const late = g.harvestEndDate && g.harvestEndDate < todayIso;
    items.push({
      id: `harvest-${x.pl.id}`, priority: late ? 1 : 2, category: 'harvest', icon: x.plant.icon, plantId: x.plant.id, bedId: x.bed.id, plantingIds: [x.pl.id],
      title: late ? `${x.plant.name} in ${x.bed.name} is past its harvest window` : `Harvest ${x.plant.name} in ${x.bed.name}`,
      detail: late ? 'Pick what’s left and pull the plants to free the square for the next crop.' : `Ready since ${fmtDate(g.maturityDate)}${g.harvestEndDate ? `, keeps going until ~${fmtDate(g.harvestEndDate)}` : ''}. Regular picking keeps plants producing.`,
      action: { kind: 'harvest', plantingId: x.pl.id, bedId: x.bed.id },
    });
  }
  // Merge harvest items of the same crop & bed.
  const merged = new Map<string, AgendaItem>();
  for (const it of items.filter((i) => i.category === 'harvest')) {
    const k = it.title;
    const m = merged.get(k);
    if (m) m.plantingIds!.push(...(it.plantingIds ?? []));
    else merged.set(k, it);
  }
  const nonHarvest = items.filter((i) => i.category !== 'harvest');
  items.length = 0;
  items.push(...nonHarvest, ...merged.values());

  // --- Scheduled tasks (start seeds indoors, harden off, sow, plant out, prep, side-dress)
  const years = agendaSeasons(garden, today);
  const recentJournal = (title: string, date: string) => garden.journal.some((e) => e.text === title && e.date >= isoDate(addDays(parseIso(date), -14)));
  const plantings = new Map(garden.beds.flatMap((b) => b.plantings.map((p) => [p.id, p] as const)));
  for (const y of years)
    for (const t of gardenTasks(garden, y)) {
      // Seed starting shows a week ahead (time to find trays and seed); everything else 3 days ahead.
      const ahead = t.kind === 'start-indoors' ? 7 : 3;
      if (t.done || t.kind === 'harvest' || t.date > isoDate(addDays(today, ahead))) continue;
      if ((t.endDate ?? t.date) < isoDate(addDays(today, -21))) continue;
      if ((t.kind === 'side-dress' || t.kind === 'prep' || t.kind === 'perennial-care' || t.kind === 'harden-off') && recentJournal(t.title, t.date)) continue;
      const plant = PLANT_BY_ID[t.plantId];
      if (!plant) continue;
      const pls = t.plantingIds.map((id) => plantings.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
      const overdue = t.date < todayIso;
      const due = overdue ? `Was due ${fmtDate(t.date)}.` : t.date === todayIso ? 'Due today.' : `Due ${fmtDate(t.date, { weekday: 'long', month: 'short', day: 'numeric' })}.`;
      const base = { plantId: t.plantId, bedId: t.bedId, plantingIds: t.plantingIds, icon: plant.icon };
      const squares = t.plantingIds.length > 1 ? ` (${t.plantingIds.length} squares)` : '';

      // Planting out (or sowing a frost-tender crop): hold off while frost is in the forecast.
      if (t.kind === 'transplant' || (t.kind === 'direct-sow' && plant.frost === 'tender')) {
        const chk = plantOutCheck(plant, weather.daily, t.date > todayIso ? t.date : todayIso);
        if (chk.frost) {
          const after = fmtDate(addDays(parseIso(chk.frost.date), 1), { weekday: 'long', month: 'short', day: 'numeric' });
          const through = fmtDate(chk.frost.date, { weekday: 'short', month: 'short', day: 'numeric' });
          const own = pls.some((p) => startsIndoors(p, plant));
          items.push({
            ...base, id: `hold-${t.kind}-${t.plantingIds[0]}-${t.date}`, priority: 1, category: 'frost',
            title: `Wait to ${t.kind === 'transplant' ? 'plant out' : 'sow'} ${plant.name}: ${cToF(chk.frost.lowC).toFixed(0)}°F forecast`,
            detail: t.kind === 'transplant'
              ? `${due} Frost is forecast through the night of ${through}. ${own ? 'Keep the seedlings inside (harden them off on mild days)' : 'Keep the plants sheltered'} and plant out from ${after}.`
              : `${due} Frost is forecast through the night of ${through} — seedlings up by then would be killed. Sow from ${after}.`,
          });
          continue;
        }
        const notes: string[] = [];
        const sown = pls.map((p) => p.sownIndoorsOn).filter((d): d is string => !!d).sort()[0];
        if (t.kind === 'transplant' && sown) notes.push(`Your seedlings are ${weeksOld(sown, today)} weeks old.`);
        if (chk.cold) notes.push(`Nights still dip to ${cToF(chk.cold.lowC).toFixed(0)}°F until ${fmtDate(chk.cold.date, { weekday: 'short', month: 'short', day: 'numeric' })} — ${plant.name.toLowerCase()} barely grows below ${cToF(plant.baseTempC).toFixed(0)}°F, so a few days’ wait (or a cover at night) costs nothing.`);
        items.push({
          ...base, id: `task-${t.kind}-${t.plantingIds[0]}-${t.date}`, priority: overdue || t.date === todayIso ? 1 : 2, category: 'task',
          title: `${t.title}${squares}`, detail: [due, ...notes, t.detail ?? ''].filter(Boolean).join(' '),
          action: { kind: 'planted', plantingIds: t.plantingIds },
        });
        continue;
      }

      if (t.kind === 'start-indoors') {
        const n = pls.reduce((s, p) => s + plantCount(p, plant), 0);
        const out = pls.map((p) => plantingInterval(p, garden.site).start).sort((a, b) => a.getTime() - b.getTime())[0];
        items.push({
          ...base, id: `task-${t.kind}-${t.plantingIds[0]}-${t.date}`, priority: overdue || t.date === todayIso ? 1 : 2, category: 'task',
          title: `${t.title}: sow ${cellsFor(n)} cell${cellsFor(n) > 1 ? 's' : ''} for ${n} plant${n > 1 ? 's' : ''}`,
          detail: [due, germText(plant), SOW_INDOORS_HOW, out ? `They go out around ${fmtDate(out)}.` : ''].filter(Boolean).join(' '),
          action: { kind: 'sown-indoors', plantingIds: t.plantingIds },
        });
        continue;
      }

      items.push({
        ...base, id: `task-${t.kind}-${t.plantingIds[0]}-${t.date}`, priority: overdue || t.date === todayIso ? 1 : 2, category: 'task',
        title: `${t.title}${squares}`,
        detail: [due, t.kind === 'harden-off' ? hardenOffText(plant) : t.detail ?? ''].filter(Boolean).join(' '),
        action: t.kind === 'direct-sow' ? { kind: 'planted', plantingIds: t.plantingIds }
          : t.kind === 'side-dress' || t.kind === 'prep' || t.kind === 'perennial-care' || t.kind === 'harden-off'
            ? { kind: 'log', text: t.title, plantId: t.plantId, bedId: t.bedId, journalKind: t.kind === 'side-dress' ? 'fertilize' : t.kind === 'harden-off' ? 'note' : 'amend' }
            : undefined,
      });
    }

  // --- Pests & diseases
  items.push(...agendaRiskItems(garden, weather, season));

  // --- Soil (season prep: within 10 weeks before last frost, or in fall)
  const lf = parseIso(`${planningYear(garden.site, today)}-${garden.site.lastFrost}`);
  const prepTime = today >= addDays(lf, -70) && today <= lf;
  const fall = today >= parseIso(`${today.getFullYear()}-${garden.site.firstFrost}`);
  if (prepTime || fall) {
    const y = planningYear(garden.site, today);
    const untested: string[] = [];
    for (const bed of garden.beds) {
      const s = soilAdvice(bed, garden.site, y);
      if (s.amendment)
        items.push({
          id: `soil-${bed.id}`, priority: 3, category: 'soil', icon: '🪣', bedId: bed.id,
          title: `${bed.name}: ${s.amendment.product === 'lime' ? 'lime' : 'sulfur'} to bring pH ${s.test?.ph} → ${s.target?.target}`,
          detail: `${s.amendment.lbTotal.toFixed(1)} lb for this bed. ${s.amendment.note}`,
          action: { kind: 'log', text: `Applied ${s.amendment.product} to ${bed.name}`, bedId: bed.id, journalKind: 'amend' },
        });
      else if (!s.test) untested.push(bed.name);
    }
    if (untested.length)
      items.push({
        id: 'soiltest', priority: 3, category: 'soil', icon: '🧪',
        title: `Get a soil test before the season${untested.length === garden.beds.length && untested.length > 1 ? '' : `: ${untested.join(', ')}`}`,
        detail: `${untested.length === garden.beds.length && untested.length > 1 ? 'None of your beds has one yet. ' : ''}pH and N-P-K from an extension lab tell you exactly what to add.`,
      });
  }

  // --- What to sow/plant now that isn't in the plan yet
  const planned = new Set(garden.beds.flatMap((b) => b.plantings.filter((p) => p.season >= cur).map((p) => p.plantId)));
  const opportunities = plantNow(garden.site, today).filter((x) => !planned.has(x.plant.id) && x.action !== 'start-indoors');
  if (opportunities.length)
    items.push({
      id: 'plant-now', priority: 3, category: 'plan', icon: '🌱',
      title: `In season to plant now: ${opportunities.slice(0, 6).map((x) => x.plant.name).join(', ')}${opportunities.length > 6 ? '…' : ''}`,
      detail: 'Open Beds and click an empty square to schedule one.',
    });

  return items.sort((a, b) => a.priority - b.priority || order(a.category) - order(b.category));
}

/**
 * The look-ahead: scheduled jobs (incl. harvest windows opening) that the agenda doesn't show yet —
 * beyond its 3-day horizon (7 days for seed starting) and up to `days` ahead.
 */
export function upcomingTasks(garden: Garden, todayIso: string, days = 14): Task[] {
  const today = parseIso(todayIso);
  const to = isoDate(addDays(today, days));
  const after = (t: Task) => isoDate(addDays(today, t.kind === 'start-indoors' ? 7 : 3));
  const years = agendaSeasons(garden, today);
  const journaled = (t: Task) => garden.journal.some((e) => e.text === t.title && e.date >= isoDate(addDays(parseIso(t.date), -14)));
  const seen = new Set<string>();
  const out: Task[] = [];
  for (const y of years)
    for (const t of gardenTasks(garden, y)) {
      if (t.done || t.date <= after(t) || t.date > to) continue;
      if (t.kind === 'harvest' && PLANT_BY_ID[t.plantId]?.perennial) continue;
      if ((t.kind === 'side-dress' || t.kind === 'prep' || t.kind === 'perennial-care' || t.kind === 'harden-off') && journaled(t)) continue;
      const k = `${t.kind}|${t.bedId}|${t.plantId}|${t.date}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(t);
    }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

const ORDER: AgendaCategory[] = ['frost', 'heat', 'water', 'harvest', 'task', 'disease', 'pest', 'soil', 'plan'];
const order = (c: AgendaCategory) => ORDER.indexOf(c);

/** Plain-text digest for notifications. */
export function agendaDigest(items: AgendaItem[], max = 8): { title: string; message: string; shown: AgendaItem[] } {
  const urgent = items.filter((i) => i.priority <= 1);
  const top = items.filter((i) => i.priority <= 2).slice(0, max);
  const title = urgent.length ? `🌱 Garden: ${urgent.length} thing${urgent.length > 1 ? 's need' : ' needs'} you today` : '🌱 Garden: all good today';
  const message = top.length ? top.map((i) => `${i.icon} ${i.title}`).join('\n') : 'Nothing urgent. Enjoy the garden!';
  return { title, message, shown: top };
}
