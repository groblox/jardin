// Jardin's own sensors in Home Assistant: each bed's soil water and next watering, and today's to-dos.
import type { AgendaItem } from '../../src/core/today/today.ts';
import type { Garden } from '../../src/core/model/types.ts';
import { mmToIn } from '../../src/core/shared/util.ts';
import type { HomeAssistant } from '../integrations/home-assistant/index.ts';
import type { Irrigation } from '../irrigation/irrigation.ts';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'bed';

export async function publishSensors(garden: Garden, items: AgendaItem[], ha: Pick<HomeAssistant, 'publishSensor'>, irrigation: Pick<Irrigation, 'evaluate'>) {
  for (const bed of garden.beds) {
    const { sim, rec, weather } = await irrigation.evaluate(bed);
    const day = sim.days.find((d) => d.date === weather.today) ?? sim.days[sim.days.length - 1];
    await ha.publishSensor(`${slug(bed.name)}_soil_water`, Math.round((day?.available ?? 0) * 100), {
      unit_of_measurement: '%', friendly_name: `${bed.name} soil water (Jardin)`, icon: 'mdi:water-percent', state_class: 'measurement',
      recommendation: rec.action, message: rec.message, water_in: +mmToIn(rec.depthMm).toFixed(2), gallons: +rec.gallons.toFixed(1),
      minutes: Math.round(rec.minutes), next_watering: rec.date ?? (rec.action === 'water-now' ? weather.today : null),
    });
  }
  const urgent = items.filter((i) => i.priority <= 1);
  await ha.publishSensor('todo_today', urgent.length, {
    friendly_name: 'Garden to-dos today (Jardin)', icon: 'mdi:sprout', items: urgent.map((i) => i.title), all: items.slice(0, 20).map((i) => i.title),
  });
}
