// Wave 1 of the improvement plan: clamped number fields (5.3), the Automatic-watering guard and
// summary (5.2), and sun-map recomputes that ignore sky photos (4.4).
import { describe, it, expect } from 'vitest';
import { clampedNumber } from '../src/ui/components/Field.tsx';
import { autoSummary, autoWateringBlocker } from '../src/core/water/valves.ts';
import { sunInputsKey } from '../src/core/sun/sunmap.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import type { BedIrrigation, SkyPhoto } from '../src/core/model/types.ts';

describe('clampedNumber (every NumberInput commits through it)', () => {
  it('clamps to the limits', () => {
    expect(clampedNumber('0', 0.01)).toBe(0.01);
    expect(clampedNumber('40', 3, 10)).toBe(10);
    expect(clampedNumber('-5', 0)).toBe(0);
    expect(clampedNumber('6.5', 3, 10)).toBe(6.5);
  });
  it('passes values through when there are no limits', () => {
    expect(clampedNumber('-12.25')).toBe(-12.25);
  });
  it('rejects text that is not a number (the old value is put back)', () => {
    expect(clampedNumber('')).toBeNull();
    expect(clampedNumber('-')).toBeNull();
    expect(clampedNumber('abc', 0, 1)).toBeNull();
  });
});

describe('Automatic watering guard and summary', () => {
  const irr: BedIrrigation = { ...sampleGarden().beds[0].irrigation, valveEntity: 'switch.bed_1_valve', windowStartHour: 5, windowEndHour: 9, maxMinutes: 30, rainSkipIn: 0.15 };

  it('needs the server and a valve', () => {
    expect(autoWateringBlocker(false, irr)).toBe('no-server');
    expect(autoWateringBlocker(true, { ...irr, valveEntity: undefined })).toBe('no-valve');
    expect(autoWateringBlocker(true, irr)).toBeNull();
  });

  it('says the window, the cap, the rain skip and the valve', () => {
    const s = autoSummary(irr);
    expect(s).toContain('between 5:00 and 9:00');
    expect(s).toContain('at most 30 min');
    expect(s).toContain('0.15" or more of rain');
    expect(s).toContain('switch.bed_1_valve');
  });
});

describe('sunInputsKey (when the sun map is recomputed)', () => {
  const site = sampleGarden().site;
  const photo: SkyPhoto = { id: 'p1', name: 'bed', x: 10, y: 12, headingDeg: 0, headingSource: 'manual', width: 4096, height: 2048 };

  it('ignores sky photos, the underlay, the lot outline and the name', () => {
    const k = sunInputsKey(site, 0);
    expect(sunInputsKey({ ...site, skyPhotos: [photo] }, 0)).toBe(k);
    expect(sunInputsKey({ ...site, skyPhotos: [{ ...photo, result: { sunHours: 6, maxSunHours: 12, months: [], computedAt: '' } }] }, 0)).toBe(k);
    expect(sunInputsKey({ ...site, name: 'Elsewhere', boundary: [[0, 0], [40, 0], [40, 30]] }, 0)).toBe(k);
    expect(sunInputsKey({ ...site, underlay: { dataUrl: 'data:x', x: 0, y: 0, widthFt: 50, opacity: 1 } }, 0)).toBe(k);
  });

  it('changes with what casts shade', () => {
    const k = sunInputsKey(site, 0);
    expect(site.obstacles.length).toBeGreaterThan(0);
    expect(sunInputsKey({ ...site, obstacles: site.obstacles.slice(1) }, 0)).not.toBe(k);
    expect(sunInputsKey({ ...site, northDeg: (site.northDeg + 10) % 360 }, 0)).not.toBe(k);
  });

  it('counts the map frame and the height grid only with a LiDAR scan', () => {
    const geo = { lat: site.lat, lon: site.lon, x: 1, y: 2 };
    expect(sunInputsKey({ ...site, geo }, 3)).toBe(sunInputsKey(site, 0));
    const scan = { ...site, shadeSource: 'lidar' as const };
    expect(sunInputsKey({ ...scan, geo }, 0)).not.toBe(sunInputsKey(scan, 0));
    expect(sunInputsKey(scan, 1)).not.toBe(sunInputsKey(scan, 0));
  });
});
