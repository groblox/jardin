// Each bed's soil sensor and the valves, polled while a server is behind the page.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Bed } from '../../core/model/types.ts';
import { freshValues, staleReadings, type EntityReading } from '../../core/water/sensors.ts';
import { api, type IrrigationStatus } from '../api.ts';

const SENSOR_MS = 30_000;
const IRRIGATION_MS = 15_000;

export function useWatering(server: boolean, beds: Bed[]) {
  const [irrigation, setIrrigation] = useState<IrrigationStatus | null>(null);
  const [raw, setRaw] = useState<Record<string, EntityReading>>({});

  const sensors = JSON.stringify(beds.flatMap((b) => (b.irrigation.moistureEntity ? [[b.id, b.irrigation.moistureEntity]] : [])));
  useEffect(() => {
    if (!server) return;
    let live = true;
    const load = async () => {
      const pairs = JSON.parse(sensors) as [string, string][];
      const readings = await Promise.all(pairs.map(async ([bed, entity]) => [bed, await api.value(entity).catch(() => ({ value: null }))] as const));
      if (live) setRaw(Object.fromEntries(readings));
    };
    void load();
    const t = setInterval(load, SENSOR_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [server, sensors]);

  const refreshIrrigation = useCallback(async () => {
    if (server) await api.irrigation().then(setIrrigation, () => {});
  }, [server]);
  useEffect(() => {
    if (!server) return;
    void refreshIrrigation();
    const t = setInterval(refreshIrrigation, IRRIGATION_MS);
    return () => clearInterval(t);
  }, [server, refreshIrrigation]);

  // Age is judged at each poll, by the same rule the server uses.
  const { readings, staleSensors } = useMemo(() => {
    const now = Date.now();
    return { readings: freshValues(raw, now), staleSensors: staleReadings(raw, now) };
  }, [raw]);
  return useMemo(
    () => ({
      irrigation, refreshIrrigation,
      /** Soil moisture by bed id. A stale reading is null here; `staleSensors` says which those are. */
      readings, staleSensors,
    }),
    [irrigation, refreshIrrigation, readings, staleSensors],
  );
}
