// Everything the pages work out from a garden, worked out once.
import type { Garden } from '../../src/core/model/types.ts';
import { plannedHealth } from '../../src/core/care/outlook.ts';
import { soilAdvice } from '../../src/core/crops/soil.ts';
import { bedSummary, bedWarnings, goodCompany } from '../../src/core/planning/bed.ts';
import { icsCalendar, taskEvents } from '../../src/core/planning/ics.ts';
import { seasonYields } from '../../src/core/planning/journal.ts';
import { bedTiles } from '../../src/core/planning/place.ts';
import { seedNeeds } from '../../src/core/planning/seeds.ts';
import { simulateSeason } from '../../src/core/planning/simulate.ts';
import { seedStartRows } from '../../src/core/planning/seedstart.ts';
import { gardenTasks } from '../../src/core/planning/tasks.ts';
import { buildScene } from '../../src/core/scene/scene.ts';
import { instantShade } from '../../src/core/sun/sunmap.ts';
import { buildAgenda } from '../../src/core/today/today.ts';
import { nextInPlan, planCoverage } from '../../src/core/today/seasonstrip.ts';
import { evaluateBed } from '../../src/core/water/balance.ts';
import { today, TODAY, weather, YEAR } from './gardens.ts';

export function allNumbers(garden: Garden) {
  const w = weather({}, { hourly: true });
  const { site, beds } = garden;
  const tasks = gardenTasks(garden, YEAR);
  return {
    today: buildAgenda({ garden, weather: w, season: { days: w.daily, today: TODAY }, events: [], readings: {} }),
    strip: [planCoverage(garden, TODAY), nextInPlan(garden, TODAY)],
    beds: beds.map((b) => [bedWarnings(b, site, () => 7, YEAR), goodCompany(b, site, YEAR), bedSummary(b, site, YEAR, today()), bedTiles(b, site, { season: YEAR, view: today() }), soilAdvice(b, site, YEAR)]),
    plan: [tasks, icsCalendar('Plan', taskEvents(garden, tasks), today()), seedStartRows(garden, YEAR, today()), seedNeeds(garden, YEAR + 1, today())],
    water: beds.map((b) => evaluateBed(b, w, [])),
    simulation: beds.map((b) => simulateSeason(garden, b, w.daily, YEAR)),
    health: plannedHealth(garden, today()),
    harvests: seasonYields(garden, YEAR),
    shade: instantShade(site, new Date(`${TODAY}T18:00:00Z`), 2).trans,
    scene: buildScene(garden, today()),
  };
}
