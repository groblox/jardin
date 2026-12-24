// What a new lot, bed, valve and notification setting start as.
import type { Bed, BedIrrigation, NotifySettings } from '../model/types.ts';
import { uid } from '../shared/util.ts';

export const defaultIrrigation = (): BedIrrigation => ({
  sensorDry: 15,
  sensorWet: 55,
  flowGpm: 0.5,
  efficiency: 0.9,
  mode: 'suggest',
  windowStartHour: 5,
  windowEndHour: 9,
  maxMinutes: 30,
  rainSkipIn: 0.15,
});

export function newBed(partial: Partial<Bed> = {}): Bed {
  return {
    id: uid('bed'),
    name: 'New bed',
    x: 10,
    y: 10,
    widthFt: 4,
    lengthFt: 4,
    heightFt: 1,
    soilDepthIn: 12,
    soil: 'raised-mix',
    mulched: true,
    plantings: [],
    irrigation: defaultIrrigation(),
    ...partial,
  };
}

export const defaultNotify = (): NotifySettings => ({ dailyDigest: true, digestHour: 7, frostAlerts: true, publishSensors: true });

/** A place to start from: central Philadelphia, a lot of 80 × 100 ft, north up. */
export const DEFAULT_LOT = { lat: 39.95, lon: -75.16, widthFt: 80, depthFt: 100, northDeg: 0, lastFrost: '04-15', firstFrost: '10-25' };
