// The site's laser scan, when one was fetched: loaded once from the server, then laid over the map again
// whenever the map frame moves.
import { useEffect, useMemo, useState } from 'react';
import type { Site } from '../../core/model/types.ts';
import { decodeLidar, toHeightfield, type LidarGrid } from '../../core/site/lidar.ts';
import type { ShadeSite } from '../../core/sun/transmission.ts';
import { api } from '../api.ts';

export function useScan(server: boolean, site: Site) {
  const [grid, setGrid] = useState<LidarGrid | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ref = server ? site.lidar : undefined;
  const key = ref ? `${ref.source}|${ref.lat}|${ref.lon}|${ref.radiusM}` : '';
  useEffect(() => {
    if (!ref) return setGrid(null);
    let live = true;
    setLoading(true);
    setError(null);
    api
      .lidar(ref.lat, ref.lon, ref.radiusM, ref.source)
      .then((payload) => live && setGrid(decodeLidar(payload)))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const frame = JSON.stringify([site.geo, site.northDeg, site.lat, site.lon]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hf = useMemo(() => (grid ? toHeightfield(site, grid) : null), [grid, frame]);
  return useMemo(
    () => ({
      lidar: { grid, hf, loading, error },
      /** The site with its scan: what every shade calculation takes. */
      shadeSite: { ...site, scan: hf } as ShadeSite,
    }),
    [site, grid, hf, loading, error],
  );
}
