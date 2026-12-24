import { useState } from 'react';
import { useGarden } from './state/garden.tsx';
import { api } from './api.ts';
import { estimateFrostDates } from '../core/weather/weather.ts';
import { withFrostDates } from '../core/gardenfile/location.ts';

/** Estimate average frost dates from 10 years of local weather and save them for (lat, lon). */
export function useFrostEstimate() {
  const { server, update } = useGarden();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'warning' | 'critical'; text: string } | null>(null);
  const run = async (lat: number, lon: number) => {
    setBusy(true);
    setMsg(null);
    try {
      const y = new Date().getFullYear();
      const days = await api.archive(server, lat, lon, `${y - 10}-01-01`, `${y - 1}-12-31`);
      const f = estimateFrostDates(days, lat);
      const frostAt = { lat, lon };
      if (!f) {
        update((g) => ({ ...g, site: { ...g.site, frostAt } }));
        setMsg({ tone: 'warning', text: 'No frosts in the last 10 years here — set dates by hand if you do get them.' });
      } else {
        let moved = 0;
        update((g) => {
          const r = withFrostDates(g, { lastFrost: f.lastFrost, firstFrost: f.firstFrost, frostAt });
          moved = r.moved;
          return r.garden;
        });
        setMsg({ tone: 'good', text: `Median of ${f.years} years (night low ≤ 32°F).${moved ? ` ${moved} planned planting${moved > 1 ? 's' : ''} moved to match.` : ''} Low spots and valleys can frost later — Today warns you before planting out if frost is forecast.` });
      }
    } catch (e: any) {
      setMsg({ tone: 'critical', text: `Couldn’t load weather history: ${e.message}` });
    } finally {
      setBusy(false);
    }
  };
  return { busy, msg, run };
}
