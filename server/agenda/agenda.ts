// Today's list, worked out on the server from the same rules as the page, for the digest and the sensors.
import { applyMarks } from '../../src/core/today/agendamarks.ts';
import { buildAgenda, type AgendaItem } from '../../src/core/today/today.ts';
import { checkReading, freshValues, sensorEntityIds, type EntityReading } from '../../src/core/water/sensors.ts';
import { discoverSoilProbes, plantingProbeIds } from '../../src/core/water/soilprobes.ts';
import type { Garden } from '../../src/core/model/types.ts';
import type { Clock } from '../clock.ts';
import type { HomeAssistant } from '../integrations/home-assistant/index.ts';
import { entityLite } from '../integrations/home-assistant/entity.ts';
import type { Weather } from '../integrations/weather.ts';
import type { Irrigation } from '../irrigation/irrigation.ts';

export interface AgendaDeps {
  garden: () => Garden;
  ha: Pick<HomeAssistant, 'read' | 'states'>;
  weather: Pick<Weather, 'forecast' | 'season'>;
  irrigation: Pick<Irrigation, 'state'>;
  clock: Clock;
}

export interface Agenda {
  items: AgendaItem[];
  today: string;
  utcOffsetSeconds: number;
}

export async function computeAgenda({ garden: getGarden, ha, weather: wx, irrigation, clock }: AgendaDeps): Promise<Agenda> {
  const garden = getGarden();
  const { lat, lon } = garden.site;
  const weather = await wx.forecast(lat, lon);
  const season = await wx.season(lat, lon).catch(() => undefined);

  // A sensor that stopped reporting must not raise (or hide) a watering item from its last value.
  const readings: Record<string, number | null> = {};
  for (const b of garden.beds) readings[b.id] = checkReading(await ha.read(b.irrigation.moistureEntity), clock.now()).value;

  // Probes sitting in plantings count too: their readings feed the planting alerts.
  const probes = plantingProbeIds(garden);
  const raw: Record<string, EntityReading> = {};
  for (const id of new Set([...sensorEntityIds(garden.sensors), ...probes])) {
    const r = await ha.read(id);
    if (r) raw[id] = r;
  }
  // The probes' numbers for the alerts (only looked up when a planting has a probe).
  const soilProbes = probes.length ? discoverSoilProbes((await ha.states().catch(() => [])).map(entityLite)) : undefined;

  const { events, active } = irrigation.state();
  const items = buildAgenda({ garden, weather, season, events, readings, activeRuns: active.map((r) => r.bedId), sensorValues: freshValues(raw, clock.now()), soilProbes });
  // What you marked done, snoozed or skipped on Today stays out of the digest and alerts too.
  return { items: applyMarks(items, garden.agendaMarks, weather.today), today: weather.today, utcOffsetSeconds: weather.utcOffsetSeconds };
}
