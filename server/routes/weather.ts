import { badRequest } from '../http/errors.ts';
import { placeParam, type Router } from '../http/router.ts';
import type { Services } from '../app.ts';

export function weatherRoutes(router: Router, { weather }: Services) {
  const day = (query: URLSearchParams, name: string) => {
    const v = query.get(name) ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw badRequest('Bad dates');
    return v;
  };
  router
    .on('GET', '/api/weather', ({ query }) => {
      const { lat, lon } = placeParam(query);
      return weather.forecast(lat, lon);
    })
    .on('GET', '/api/season-weather', ({ query }) => {
      const { lat, lon } = placeParam(query);
      return weather.season(lat, lon);
    })
    .on('GET', '/api/archive', ({ query }) => {
      const { lat, lon } = placeParam(query);
      return weather.archive(lat, lon, day(query, 'start'), day(query, 'end'));
    });
}
