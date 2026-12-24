import { describe, expect, it } from 'vitest';
import { azElToPixel, classifySky, findSun, headingFromSun, localToUtc, photoSun, pixelToAzEl, readPhotoMeta, skyAt } from '../src/core/sun/skyphoto.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { sunPosition } from '../src/core/sun/solar.ts';

const W = 720, H = 360;
const SKY = [120, 170, 235], SIDING = [222, 222, 216], LEAF = [40, 70, 30], GROUND = [90, 75, 55];

/** Synthetic panorama: camera faces `heading`; a white wall low in the south, a tree in the east with gaps. */
function pano(heading: number, sun?: { az: number; el: number }) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let v = 0; v < H; v++)
    for (let u = 0; u < W; u++) {
      const [az, el] = pixelToAzEl(u + 0.5, v + 0.5, heading, W, H);
      let c = el < 0 ? GROUND : SKY;
      if (el >= 0 && el < 25 && az > 150 && az < 210) c = SIDING;
      if (el >= 0 && el < 60 && az > 60 && az < 120) c = (u % 9 === 0 && v % 7 === 0) ? SKY : LEAF;
      px.set([...c, 255], (v * W + u) * 4);
    }
  if (sun) {
    const [su, sv] = azElToPixel(sun.az, sun.el, heading, W, H);
    for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) px.set([255, 255, 255, 255], ((Math.floor(sv) + dv) * W + ((Math.floor(su) + du + W) % W)) * 4);
  }
  return px;
}

describe('sky photo analysis', () => {
  it('finds open sky, foliage and a sunlit wall that is not sky', () => {
    const m = classifySky(pano(0), W, H);
    expect(skyAt(m, 0, 45, 0)).toBe(1); // open sky north
    expect(skyAt(m, 90, 30, 0)).toBeLessThan(0.3); // tree
    expect(skyAt(m, 180, 10, 0)).toBe(0); // bright siding low in the south: not joined to the sky overhead
    expect(skyAt(m, 180, 40, 0)).toBe(1); // above the wall
    expect(skyAt(m, 0, -10, 0)).toBe(0); // ground
  });

  it('works out which way the camera faced from the sun', () => {
    const when = new Date(Date.UTC(2026, 5, 15, 18, 0));
    const site = sampleGarden().site;
    const sp = sunPosition(when, site.lat, site.lon);
    const img = pano(37, { az: sp.azimuth, el: sp.elevation });
    const found = findSun(img, W, H)!;
    expect(found).not.toBeNull();
    const heading = headingFromSun(found.u, W, sp.azimuth);
    expect(Math.abs(((heading - 37 + 540) % 360) - 180)).toBeLessThan(1);
    const [, el] = pixelToAzEl(found.u, found.v, heading, W, H);
    expect(el).toBeCloseTo(sp.elevation, 0);
  });

  it('counts fewer sun hours behind obstructions', () => {
    const site = sampleGarden().site;
    const open = classifySky(new Uint8ClampedArray(W * H * 4).map((_, i) => (i % 4 === 3 ? 255 : Math.floor(i / 4) < (W * H) / 2 ? SKY[i % 4] : GROUND[i % 4])), W, H);
    const clear = photoSun(site, open, 0, 2026);
    expect(clear.sunHours).toBeCloseTo(clear.maxSunHours, 0);
    const blocked = photoSun(site, classifySky(pano(0), W, H), 0, 2026);
    expect(blocked.sunHours).toBeLessThan(clear.sunHours - 1);
    expect(blocked.months).toHaveLength(12);
    // The same scene shot facing another way gives the same answer once the heading is right.
    const turned = photoSun(site, classifySky(pano(123), W, H), 123, 2026);
    expect(turned.sunHours).toBeCloseTo(blocked.sunHours, 1);
  });
});

describe('photo metadata', () => {
  /** Minimal JPEG: SOI + APP1 Exif (DateTimeOriginal, OffsetTimeOriginal, GPS) + APP1 XMP (GPano heading) + EOI. */
  function jpeg() {
    const b: number[] = [];
    const u16 = (v: number) => b.push(v & 255, v >> 8);
    const u32 = (v: number) => b.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24);
    // TIFF little-endian
    b.push(0x49, 0x49); u16(42); u32(8);
    // IFD0 @8: 2 entries (ExifIFD ptr, GPS ptr)
    u16(2);
    u16(0x8769); u16(4); u32(1); u32(38);
    u16(0x8825); u16(4); u32(1); u32(96);
    u32(0);
    // Exif IFD @38: DateTimeOriginal (ascii 20 @ 68... ) and OffsetTimeOriginal (ascii 7 inline? no: 7 > 4 → offset)
    // layout: 2 + 2*12 + 4 = 30 bytes → data starts @68
    u16(2);
    u16(0x9003); u16(2); u32(20); u32(68 - 0);
    u16(0x9011); u16(2); u32(7); u32(88 - 0 - 8 + 8);
    u32(0);
    while (b.length < 68) b.push(0);
    for (const ch of '2026:07:04 15:30:00\0') b.push(ch.charCodeAt(0));
    while (b.length < 96) b.push(0);
    // GPS IFD @96: LatRef, Lat, LonRef, Lon → 2 + 4*12 + 4 = 54 → rationals @152 and @176
    u16(4);
    u16(1); u16(2); u32(2); b.push(0x4e, 0, 0, 0); // 'N'
    u16(2); u16(5); u32(3); u32(152);
    u16(3); u16(2); u32(2); b.push(0x57, 0, 0, 0); // 'W'
    u16(4); u16(5); u32(3); u32(176);
    u32(0);
    while (b.length < 152) b.push(0);
    for (const [n, d] of [[33, 1], [24, 1], [2678, 100], [86, 1], [50, 1], [96, 1]]) { u32(n); u32(d); }
    // OffsetTimeOriginal text @88 would collide with GPS — put it after the rationals instead and patch the pointer.
    const offAt = b.length;
    for (const ch of '-05:00\0') b.push(ch.charCodeAt(0));
    const tiff = Uint8Array.from(b);
    new DataView(tiff.buffer).setUint32(38 + 2 + 12 + 8, offAt, true);
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const xmp = [...new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:Description GPano:ProjectionType="equirectangular" GPano:PoseHeadingDegrees="212.5"/></x:xmpmeta>')];
    const seg = (data: number[]) => [0xff, 0xe1, ((data.length + 2) >> 8) & 255, (data.length + 2) & 255, ...data];
    return Uint8Array.from([0xff, 0xd8, ...seg(exif), ...seg(xmp), 0xff, 0xd9]);
  }

  it('reads time, GPS and the GPano heading', () => {
    const m = readPhotoMeta(jpeg());
    expect(m.takenLocal).toBe('2026-07-04T15:30:00');
    expect(m.offset).toBe('-05:00');
    expect(m.lat).toBeCloseTo(33 + 24 / 60 + 26.78 / 3600, 5);
    expect(m.lon).toBeCloseTo(-(86 + 50 / 60 + 96 / 3600), 5);
    expect(m.heading).toBe(212.5);
    expect(m.equirect).toBe(true);
  });

  it('turns local camera time into UTC', () => {
    expect(localToUtc('2026-07-04T15:30:00', { offset: '-05:00' }).toISOString()).toBe('2026-07-04T20:30:00.000Z');
    expect(localToUtc('2026-11-06T10:00:00', { timeZone: 'America/Chicago' }).toISOString()).toBe('2026-11-06T16:00:00.000Z');
    expect(localToUtc('2026-07-04T10:00:00', { timeZone: 'America/Chicago' }).toISOString()).toBe('2026-07-04T15:00:00.000Z');
  });
});
