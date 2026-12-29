import { badRequest } from '../http/errors.ts';
import { numberParam, type Router } from '../http/router.ts';
import { entityLite } from '../integrations/home-assistant/entity.ts';
import type { Services } from '../app.ts';

const MAX_HISTORY_HOURS = 24 * 30;

export function homeAssistantRoutes(router: Router, { ha }: Services) {
  router
    .on('GET', '/api/ha/status', () => ha.status())
    .on('PUT', '/api/ha/config', async ({ body }) => {
      const { url, token } = await body();
      return ha.configure({ url, token });
    })
    .on('GET', '/api/ha/entities', async () => (await ha.states()).map(entityLite))
    .on('GET', '/api/ha/history', ({ query }) => {
      const entity = query.get('entity');
      if (!entity) throw badRequest('Missing entity');
      return ha.history(entity, Math.min(MAX_HISTORY_HOURS, numberParam(query, 'hours')));
    })
    // The raw value with its timestamps: the page applies the same staleness rule as the server.
    .on('GET', '/api/ha/value', async ({ query }) => (await ha.read(query.get('entity') ?? undefined)) ?? { value: null });
}
