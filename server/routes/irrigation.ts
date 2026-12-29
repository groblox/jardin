import { notFound } from '../http/errors.ts';
import type { Router } from '../http/router.ts';
import type { Services } from '../app.ts';

export function irrigationRoutes(router: Router, { garden, irrigation }: Services) {
  router
    .on('GET', '/api/irrigation', () => irrigation.state())
    .on('GET', '/api/irrigation/:bed/evaluate', async ({ params }) => {
      const bed = garden.current().beds.find((b) => b.id === params.bed);
      if (!bed) throw notFound('Unknown bed');
      const { rec, reading, sensorFraction, sim } = await irrigation.evaluate(bed);
      return { rec, reading, sensorFraction, taw: sim.taw, raw: sim.raw };
    })
    .on('POST', '/api/irrigation/:bed/run', async ({ params, body }) => irrigation.start(params.bed, Number((await body()).minutes)))
    .on('POST', '/api/irrigation/:bed/stop', async ({ params }) => {
      await irrigation.stop(params.bed);
      return irrigation.state();
    })
    .on('POST', '/api/irrigation/:bed/log', async ({ params, body }) => {
      const { minutes, note } = await body();
      await irrigation.logByHand(params.bed, Number(minutes), note);
      return irrigation.state();
    });
}
