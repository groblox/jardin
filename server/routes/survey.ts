// "Survey my yard": public maps, fetched by the server.
import { numberParam, placeParam, type Router } from '../http/router.ts';
import type { Services } from '../app.ts';

export function surveyRoutes(router: Router, { canopy, osm, lidar }: Services) {
  const area = (query: URLSearchParams) => ({ ...placeParam(query), radius: numberParam(query, 'radius') });
  router
    .on('GET', '/api/geocode', ({ query }) => osm.geocode(query.get('q') ?? ''))
    .on('GET', '/api/survey/canopy', ({ query }) => {
      const { lat, lon, radius } = area(query);
      return canopy(lat, lon, radius);
    })
    .on('GET', '/api/survey/osm', ({ query }) => {
      const { lat, lon, radius } = area(query);
      return osm.around(lat, lon, radius);
    })
    .on('GET', '/api/survey/lidar/datasets', ({ query }) => {
      const { lat, lon } = placeParam(query);
      return lidar.datasets(lat, lon);
    })
    .on('GET', '/api/survey/lidar', ({ query }) => {
      const { lat, lon, radius } = area(query);
      return lidar.around(lat, lon, radius, query.get('dataset') ?? undefined);
    });
}
