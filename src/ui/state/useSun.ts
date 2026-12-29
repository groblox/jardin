// Sun maps, worked out in the background: one for the period chosen on Site & sun, and one for the growing
// season that says how much sun each bed gets.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isoDate } from '../../core/shared/util.ts';
import { periodDates, type SunPeriod } from '../../core/sun/samples.ts';
import { sunInputsKey, type SunMap } from '../../core/sun/sunmap.ts';
import type { ShadeSite } from '../../core/sun/transmission.ts';

/** Runs one map at a time; asking again drops the one under way. */
function useSunWorker() {
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  return useCallback((site: ShadeSite, dates: Date[], onProgress: (f: number) => void): Promise<SunMap> => {
    worker.current?.terminate();
    const w = new Worker(new URL('../sun.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    return new Promise((resolve, reject) => {
      w.onmessage = ({ data }) => {
        if (data.progress != null) onProgress(data.progress);
        if (!data.map) return;
        resolve(data.map);
        w.terminate();
      };
      w.onerror = reject;
      // The photos are large and cast no shade, so they stay here.
      w.postMessage({ site: { ...site, underlay: undefined, skyPhotos: undefined }, dates });
    });
  }, []);
}

export function useSun(ready: boolean, site: ShadeSite) {
  const [period, setPeriod] = useState<SunPeriod>('season');
  const [date, setDate] = useState(() => isoDate(new Date()));
  const [map, setMap] = useState<SunMap | null>(null);
  const [season, setSeason] = useState<SunMap | null>(null);
  const [computing, setComputing] = useState(false);
  const [progress, setProgress] = useState(0);
  const runPeriod = useSunWorker();
  const runSeason = useSunWorker();

  const year = new Date().getFullYear();
  const scanVersion = useRef({ scan: site.scan, n: 0 });
  if (scanVersion.current.scan !== site.scan) scanVersion.current = { scan: site.scan, n: scanVersion.current.n + 1 };
  const inputs = sunInputsKey(site, scanVersion.current.n);

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      setComputing(true);
      setProgress(0);
      const dates = periodDates(site, period, year, new Date(`${date}T12:00:00`));
      runPeriod(site, dates, setProgress)
        .then(setMap, () => {})
        .finally(() => setComputing(false));
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs, period, date, ready]);

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => runSeason(site, periodDates(site, 'season', year), () => {}).then(setSeason, () => {}), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs, ready]);

  const setSunPeriod = useCallback((p: SunPeriod, d?: string) => {
    setPeriod(p);
    if (d) setDate(d);
  }, []);
  return useMemo(() => ({ sun: { map, period, date, computing, progress, season }, setSunPeriod }), [map, period, date, computing, progress, season, setSunPeriod]);
}
