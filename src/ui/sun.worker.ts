/// <reference lib="webworker" />
import { computeSunMap } from '../core/sun/sunmap.ts';
import type { ShadeSite } from '../core/sun/transmission.ts';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = ({ data: { site, dates } }: MessageEvent<{ site: ShadeSite; dates: Date[] }>) => {
  const map = computeSunMap(site, dates, {
    stepMin: dates.length > 4 ? 15 : 10,
    onProgress: (progress) => self.postMessage({ progress }),
  });
  self.postMessage({ map }, [map.sunHours.buffer, map.dli.buffer, map.blocked.buffer]);
};
