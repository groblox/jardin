// Insect pests, timed by degree-days since the start of the year (°F, modified average method with
// horizontal cutoffs).
import { type RiskItem, activeCrops, type RiskLevel } from './risk.ts';
import type { DailyWeather, Garden } from '../model/types.ts';
import { cToF, parseIso } from '../shared/util.ts';

// ---------------------------------------------------------------------------
// Degree days (°F, modified average method with horizontal cutoffs)
export function degreeDaysF(w: DailyWeather, baseF: number, upperF = 86): number {
  const hi = Math.min(cToF(w.tMaxC), upperF);
  const lo = Math.max(Math.min(cToF(w.tMinC), upperF), baseF);
  return Math.max(0, (Math.max(hi, baseF) + lo) / 2 - baseF);
}

export interface PestModel {
  id: string;
  name: string;
  icon: string;
  hosts: string[];
  baseF: number;
  events: { dd: number; label: string; action: string }[];
  /** How long after the last event the pest stays a concern, in DD. */
  activeDd: number;
  /** Advice once the modelled events have passed. */
  later?: string;
}

export const PESTS: PestModel[] = [
  {
    id: 'cabbage-maggot', name: 'Cabbage root maggot', icon: '🪰', baseF: 43, activeDd: 350,
    later: 'Later generations (late summer into fall) still attack fall-sown radishes, turnips and young brassicas — keep young sowings under insect netting.',
    hosts: ['cabbage', 'broccoli', 'cauliflower', 'kale', 'radish', 'turnip', 'brussels-sprouts', 'kohlrabi', 'bok-choy', 'collards', 'arugula', 'mizuna', 'daikon', 'napa-cabbage'],
    events: [
      { dd: 200, label: 'first flies emerging', action: 'Cover brassica transplants and radish/turnip sowings with insect netting or row cover now; collars around transplant stems help.' },
      { dd: 300, label: 'peak egg laying', action: 'Keep covers sealed; check stems at the soil line for white eggs.' },
    ],
  },
  {
    id: 'onion-maggot', name: 'Onion maggot', icon: '🪰', baseF: 40, activeDd: 400,
    later: 'A late-summer generation can tunnel into bulbs near harvest — lift onions promptly once tops fall and remove culls.',
    hosts: ['onion', 'scallion', 'leek'],
    events: [
      { dd: 250, label: 'first flies emerging', action: 'Cover onions with row cover; avoid planting into soil with fresh manure or rotting onion debris.' },
      { dd: 390, label: 'peak first flight', action: 'Keep covers on; pull and destroy wilting seedlings (maggots in the bulb).' },
    ],
  },
  {
    id: 'seedcorn-maggot', name: 'Seedcorn maggot', icon: '🪰', baseF: 39, activeDd: 200,
    hosts: ['bean', 'pole-bean', 'pea', 'corn', 'cucumber', 'melon', 'cowpea', 'yardlong-bean', 'edamame', 'sour-gherkin'],
    events: [
      { dd: 200, label: 'first-generation flight peak', action: 'Wait for warm soil (60°F+) before sowing beans/corn so seeds sprout fast; avoid fresh manure.' },
      { dd: 600, label: 'second-generation flight', action: 'Re-sow gaps after the flight passes; warm soil keeps damage low.' },
    ],
  },
  {
    id: 'colorado-potato-beetle', name: 'Colorado potato beetle', icon: '🪲', baseF: 50, activeDd: 900,
    hosts: ['potato', 'eggplant', 'tomato', 'ground-cherry', 'garden-huckleberry'],
    events: [
      { dd: 185, label: 'overwintered beetles active, first egg masses', action: 'Check leaf undersides for orange egg clusters every few days and crush them; hand-pick adults. Row cover protects eggplant.' },
      { dd: 400, label: 'larvae feeding', action: 'Hand-pick larvae or use Bt-tenebrionis/spinosad while larvae are small.' },
    ],
  },
  {
    id: 'european-corn-borer', name: 'European corn borer', icon: '🐛', baseF: 50, activeDd: 500,
    hosts: ['corn', 'pepper', 'jalapeno', 'cayenne', 'habanero', 'poblano', 'banana-pepper'],
    events: [
      { dd: 375, label: 'first moths flying', action: 'Scout corn whorls and pepper fruit for shot-holes and frass.' },
      { dd: 550, label: 'peak egg laying', action: 'Treat infested whorls with Bt; destroy damaged pepper fruit.' },
    ],
  },
  {
    id: 'squash-vine-borer', name: 'Squash vine borer', icon: '🦋', baseF: 50, activeDd: 600,
    hosts: ['zucchini', 'winter-squash', 'pumpkin', 'butternut', 'yellow-squash'],
    events: [
      { dd: 900, label: 'adult moths emerging', action: 'Cover squash until flowering (then hand-pollinate) or wrap the lower stems; watch for orange-and-black day-flying moths.' },
      { dd: 1000, label: 'peak egg laying', action: 'Check stem bases for tiny brown eggs and sawdust-like frass; slit stems to remove larvae, mound soil over the wound.' },
    ],
  },
  {
    id: 'japanese-beetle', name: 'Japanese beetle', icon: '🪲', baseF: 50, activeDd: 1000,
    hosts: ['bean', 'pole-bean', 'corn', 'basil', 'okra', 'cowpea', 'yardlong-bean', 'edamame'],
    events: [{ dd: 1000, label: 'adults emerging', action: 'Shake beetles into soapy water in the cool of the morning; skip pheromone traps near the garden (they attract more).' }],
  },
];

export interface SeasonDays {
  days: DailyWeather[];
  normals?: DailyWeather[];
  today: string;
}

export function cumulative(days: DailyWeather[], baseF: number) {
  let s = 0;
  return days.map((d) => ({ date: d.date, dd: (s += degreeDaysF(d, baseF)) }));
}

export function pestRisks(garden: Garden, sw: SeasonDays): RiskItem[] {
  const crops = activeCrops(garden, parseIso(sw.today));
  const out: RiskItem[] = [];
  for (const m of PESTS) {
    const hosts = m.hosts.filter((h) => crops.has(h));
    if (!hosts.length) continue;
    const series = cumulative(sw.days, m.baseF);
    const todayIdx = series.findIndex((x) => x.date === sw.today);
    const now = todayIdx >= 0 ? series[todayIdx].dd : series[series.length - 1]?.dd ?? 0;
    const next = m.events.find((e) => e.dd > now);
    const passed = [...m.events].reverse().find((e) => e.dd <= now);
    // ETA: forecast first, then last year's weather as a stand-in for normal.
    let eta: string | undefined;
    if (next) {
      const hit = series.find((x) => x.dd >= next.dd && x.date > sw.today);
      if (hit) eta = hit.date;
      else if (sw.normals?.length) {
        let acc = series[series.length - 1]?.dd ?? now;
        const lastDate = series[series.length - 1]?.date ?? sw.today;
        for (const n of sw.normals) {
          const d = `${+n.date.slice(0, 4) + 1}${n.date.slice(4)}`;
          if (d <= lastDate) continue;
          acc += degreeDaysF(n, m.baseF);
          if (acc >= next.dd) {
            eta = d;
            break;
          }
        }
      }
    }
    const lastEvent = m.events[m.events.length - 1];
    const daysToNext = eta ? Math.round((parseIso(eta).getTime() - parseIso(sw.today).getTime()) / 86400000) : Infinity;
    let level: RiskLevel = 'low';
    let headline: string;
    let action: string;
    if (passed && now <= lastEvent.dd + m.activeDd) {
      level = 'high';
      headline = `${passed.label} (${Math.round(now)} of ${passed.dd} degree-days)`;
      action = passed.action;
    } else if (next && daysToNext <= 14) {
      level = 'watch';
      headline = `${next.label} expected around ${eta} (${Math.round(now)}/${next.dd} DD)`;
      action = next.action;
    } else if (next) {
      headline = `${next.label} at ~${next.dd} DD — now ${Math.round(now)}${eta ? `, est. ${eta}` : ''}`;
      action = next.action;
    } else {
      headline = m.later ? 'Spring flights have passed' : `Main activity has passed for this season`;
      action = m.later ?? 'Clean up crop debris after harvest to reduce overwintering.';
    }
    out.push({
      id: m.id, kind: 'pest', name: m.name, icon: m.icon, crops: hosts, level, headline, action,
      progress: { dd: now, next: next?.dd, nextLabel: next?.label, eta, base: m.baseF },
    });
  }
  return out;
}
