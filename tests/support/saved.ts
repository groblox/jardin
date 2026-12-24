// Garden files as earlier versions of Jardin wrote them.
import { sample } from './gardens.ts';

const strip = (o: any, keys: string[]) => {
  for (const k of keys) delete o[k];
};

export function savedGarden(version: string): any {
  const g: any = JSON.parse(JSON.stringify(sample()));
  if (version.startsWith('the last release')) {
    g.beds[0].rotDeg = 30;
    g.beds[0].plantings[0].note = 'From seed swap';
    g.beds[0].plantings[0].soilSensorEntity = 'sensor.soil_sensor_1';
    g.beds[1].analysis = { sunHours: 7.4, maxSunHours: 13, dli: 31, computedAt: '2027-05-01T12:00:00Z', source: 'model' };
    g.probeDryBelow = { 'sensor.soil_sensor_1': 25 };
    g.agendaMarks = { soiltest: { kind: 'skip', on: '2027-06-01', until: '2028-01-01' } };
    g.sensors = [{ id: 's', name: 'Greenhouse', temperature: 'sensor.greenhouse_temperature' }];
    g.setup = { confirmed: ['yard', 'trees'] };
    g.household = 4;
    return g;
  }
  // Before probes and the seed box.
  strip(g, ['seeds', 'sensors', 'setup', 'household', 'agendaMarks']);
  strip(g.site, ['frostAt']);
  for (const b of g.beds) strip(b, ['soilTests', 'rotDeg']);
  if (version.startsWith('before soil probes')) return g;
  // The first release had one season, no notifications and simpler beds.
  strip(g, ['notify']);
  for (const b of g.beds) {
    strip(b, ['irrigation', 'mulched', 'heightFt']);
    for (const p of b.plantings) strip(p, ['season', 'plannedOn', 'removedOn']);
  }
  return g;
}
