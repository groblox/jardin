// Everything the pages share, joined from one hook per subject.
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { withBedSun } from '../../core/sun/bedsun.ts';
import { applyMarks } from '../../core/today/agendamarks.ts';
import { agendaRiskItems } from '../../core/today/today.ts';
import { useGardenFile } from './useGardenFile.ts';
import { useNavigation } from './useNavigation.ts';
import { useScan } from './useScan.ts';
import { useSun } from './useSun.ts';
import { useWatering } from './useWatering.ts';
import { useWeather } from './useWeather.ts';

function useGardenState() {
  const file = useGardenFile();
  const { ready, server, garden, update } = file;
  const { site, beds } = garden;
  const navigation = useNavigation(ready, (id) => beds.some((b) => b.id === id));
  const weather = useWeather(ready, server, site.lat, site.lon);
  const watering = useWatering(server, beds);
  const scan = useScan(server, site);
  const sun = useSun(ready, scan.shadeSite);

  // Each bed keeps its season's sun, which the watering model on the server reads.
  const { season } = sun.sun;
  const placed = JSON.stringify([beds.map((b) => [b.id, b.x, b.y, b.widthFt, b.lengthFt, b.rotDeg]), site.skyPhotos?.map((p) => [p.id, p.x, p.y, p.result])]);
  useEffect(() => {
    if (season) update((g) => withBedSun(g, season, new Date().toISOString()), { history: false });
  }, [season, placed, update]);

  /** Pests and diseases that need a look, after Done / Snooze / Not this year. */
  const agendaRisks = useMemo(
    () => (weather.weather ? applyMarks(agendaRiskItems(garden, weather.weather, weather.seasonWeather ?? undefined), garden.agendaMarks, weather.weather.today) : []),
    [garden, weather],
  );

  return useMemo(
    () => ({ ...file, ...navigation, ...weather, ...watering, ...scan, ...sun, agendaRisks }),
    [file, navigation, weather, watering, scan, sun, agendaRisks],
  );
}

const GardenContext = createContext<ReturnType<typeof useGardenState> | null>(null);

export function GardenProvider({ children }: { children: ReactNode }) {
  return <GardenContext value={useGardenState()}>{children}</GardenContext>;
}

export function useGarden() {
  const garden = useContext(GardenContext);
  if (!garden) throw new Error('useGarden outside GardenProvider');
  return garden;
}
