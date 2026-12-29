// 360° sky photos as sun meters (the digital version of a Solar Pathfinder / hemispherical photo).
//
// An equirectangular panorama taken where a bed would go: columns are azimuth (the centre column is
// the way the camera faced, increasing clockwise), rows are elevation (+90° top … −90° bottom).
// We separate sky from obstructions, then walk the sun's path for each day of the season across
// the image and count the time it spends over open sky.
import type { Site, SkyPhoto } from '../model/types.ts';
import { daySamples, growingSeasonDates } from './samples.ts';
import { mod } from '../shared/util.ts';
import { inBed, type BedShape } from '../site/bedgeo.ts';

// ---------- metadata (EXIF + XMP GPano) ----------

export interface PhotoMeta {
  /** Local wall-clock time, "YYYY-MM-DDTHH:MM:SS". */
  takenLocal?: string;
  /** UTC offset recorded by the camera, e.g. "-05:00". */
  offset?: string;
  lat?: number;
  lon?: number;
  /** GPano pose: compass heading of the image centre, and tilt. */
  heading?: number;
  pitch?: number;
  roll?: number;
  equirect?: boolean;
}

export function readPhotoMeta(buf: Uint8Array): PhotoMeta {
  const meta: PhotoMeta = {};
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return meta;
  let p = 2;
  while (p + 4 < buf.length && buf[p] === 0xff) {
    const marker = buf[p + 1];
    if (marker === 0xda || marker === 0xd9) break; // image data starts
    const len = (buf[p + 2] << 8) | buf[p + 3];
    const seg = buf.subarray(p + 4, p + 2 + len);
    if (marker === 0xe1) {
      const head = String.fromCharCode(...seg.subarray(0, 29));
      if (head.startsWith('Exif\0\0')) readExif(seg.subarray(6), meta);
      else if (head.startsWith('http://ns.adobe.com/xap/1.0/')) readXmp(new TextDecoder().decode(seg), meta);
    }
    p += 2 + len;
  }
  return meta;
}

function readExif(t: Uint8Array, meta: PhotoMeta) {
  if (t.length < 8) return;
  const le = t[0] === 0x49;
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = (o: number) => dv.getUint16(o, le);
  const u32 = (o: number) => dv.getUint32(o, le);
  const ascii = (o: number, n: number) => String.fromCharCode(...t.subarray(o, o + n)).replace(/\0.*$/, '');
  const ifd = (off: number) => {
    const out = new Map<number, { type: number; count: number; at: number }>();
    if (off + 2 > t.length) return out;
    const n = u16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (e + 12 > t.length) break;
      const type = u16(e + 2);
      const count = u32(e + 4);
      const size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 } as Record<number, number>)[type] ?? 1;
      out.set(u16(e), { type, count, at: size * count <= 4 ? e + 8 : u32(e + 8) });
    }
    return out;
  };
  const str = (m: Map<number, { count: number; at: number }>, tag: number) => {
    const e = m.get(tag);
    return e && e.at + e.count <= t.length ? ascii(e.at, e.count) : undefined;
  };
  const rationals = (e: { count: number; at: number } | undefined) =>
    e && e.at + e.count * 8 <= t.length ? Array.from({ length: e.count }, (_, i) => u32(e.at + i * 8) / (u32(e.at + i * 8 + 4) || 1)) : undefined;

  const ifd0 = ifd(u32(4));
  const exifPtr = ifd0.get(0x8769);
  const exif = exifPtr ? ifd(u32(exifPtr.at)) : new Map();
  const dt = str(exif, 0x9003) ?? str(ifd0, 0x0132);
  const m = dt && /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(dt);
  if (m) meta.takenLocal = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  const off = str(exif, 0x9011) ?? str(exif, 0x9010);
  if (off && /^[+-]\d{2}:\d{2}$/.test(off)) meta.offset = off;
  const gpsPtr = ifd0.get(0x8825);
  if (gpsPtr) {
    const gps = ifd(u32(gpsPtr.at));
    const dms = (v?: number[]) => (v && v.length >= 3 ? v[0] + v[1] / 60 + v[2] / 3600 : undefined);
    const lat = dms(rationals(gps.get(2)));
    const lon = dms(rationals(gps.get(4)));
    if (lat != null && lon != null && (lat || lon)) {
      meta.lat = str(gps, 1) === 'S' ? -lat : lat;
      meta.lon = str(gps, 3) === 'W' ? -lon : lon;
    }
  }
}

function readXmp(x: string, meta: PhotoMeta) {
  const num = (name: string) => {
    const m = new RegExp(`GPano:${name}(?:="|>)\\s*(-?[\\d.]+)`).exec(x);
    return m ? +m[1] : undefined;
  };
  meta.heading = num('PoseHeadingDegrees');
  meta.pitch = num('PosePitchDegrees');
  meta.roll = num('PoseRollDegrees');
  if (/GPano:ProjectionType(?:="|>)\s*equirectangular/i.test(x)) meta.equirect = true;
}

/** Wall-clock time in a time zone (or with an explicit offset) → UTC. */
export function localToUtc(local: string, opts: { offset?: string; timeZone?: string } = {}): Date {
  const [d, t] = local.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi, s] = (t ?? '12:00:00').split(':').map(Number);
  const asUtc = Date.UTC(y, mo - 1, da, h, mi, s || 0);
  if (opts.offset) {
    const sign = opts.offset[0] === '-' ? -1 : 1;
    const [oh, om] = opts.offset.slice(1).split(':').map(Number);
    return new Date(asUtc - sign * (oh * 60 + om) * 60000);
  }
  if (opts.timeZone) {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: opts.timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    const zoneAt = (ms: number) => {
      const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - ms;
    };
    let utc = asUtc - zoneAt(asUtc);
    utc = asUtc - zoneAt(utc); // settle across DST changes
    return new Date(utc);
  }
  return new Date(y, mo - 1, da, h, mi, s || 0);
}

// ---------- sky / obstruction ----------

export interface SkyMask {
  w: number;
  h: number;
  /** 1 = open sky, 0 = something in the way (upper half only; the lower half is 0). */
  sky: Uint8Array;
  /** Threshold used on the sky score (0–255). */
  threshold: number;
  /** Automatic (Otsu) threshold for reference. */
  auto: number;
}

/** How sky-like a pixel is: bright and blue-ish scores high; foliage, bark and roofs low. */
const skyScore = (r: number, g: number, b: number) => Math.max(0, Math.min(255, b + 0.6 * (b - r) - 0.3 * Math.max(0, g - b)));

function otsu(hist: Uint32Array) {
  let total = 0, sum = 0;
  for (let i = 0; i < 256; i++) {
    total += hist[i];
    sum += i * hist[i];
  }
  let sumB = 0, wB = 0, best = 0, th = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      th = i;
    }
  }
  return th;
}

/**
 * Classify the upper hemisphere as sky / not sky. Bright patches low in the view that aren't joined
 * to the open sky overhead (white siding, a garage door) are treated as obstructions; small isolated
 * patches (gaps in a canopy) stay sky.
 */
export function classifySky(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, threshold?: number): SkyMask {
  const half = Math.floor(h / 2);
  const score = new Uint8Array(w * half);
  const hist = new Uint32Array(256);
  for (let i = 0; i < w * half; i++) {
    const s = skyScore(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    score[i] = s;
    hist[s | 0]++;
  }
  const auto = otsu(hist);
  const th = threshold ?? auto;
  const sky = new Uint8Array(w * h);
  for (let i = 0; i < w * half; i++) sky[i] = score[i] > th ? 1 : 0;

  // On a clear day the sky overhead is distinctly blue; then bright *neutral* surfaces low in the view
  // (white siding, a garage door) are walls, not sky. Skipped under overcast skies, which are neutral too.
  const blueness: number[] = [];
  for (let r = 0; r < Math.floor(h / 4); r++)
    for (let c = 0; c < w; c += 4) {
      const i = r * w + c;
      if (sky[i]) blueness.push(rgba[i * 4 + 2] - rgba[i * 4]);
    }
  blueness.sort((a, b) => a - b);
  const clearSky = blueness.length > 20 && blueness[Math.floor(blueness.length / 2)] > 40;
  if (clearSky)
    for (let r = Math.floor(h * (55 / 180)); r < half; r++)
      for (let c = 0; c < w; c++) {
        const i = r * w + c;
        if (sky[i] && rgba[i * 4 + 2] - rgba[i * 4] < 15) sky[i] = 0;
      }

  // Connected components (4-neighbour, wrapping left/right edges).
  const label = new Int32Array(w * half).fill(-1);
  const stack: number[] = [];
  let id = 0;
  for (let start = 0; start < w * half; start++) {
    if (!sky[start] || label[start] >= 0) continue;
    let area = 0, rowSum = 0, touchesTop = false;
    const members: number[] = [];
    stack.push(start);
    label[start] = id;
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      const r = (i / w) | 0;
      const c = i - r * w;
      area++;
      rowSum += r;
      if (r < h * 0.06) touchesTop = true;
      const nb = [r > 0 ? i - w : -1, r < half - 1 ? i + w : -1, r * w + ((c + 1) % w), r * w + ((c - 1 + w) % w)];
      for (const j of nb) if (j >= 0 && sky[j] && label[j] < 0) (label[j] = id), stack.push(j);
    }
    const meanEl = 90 - ((rowSum / area + 0.5) / h) * 180;
    if (!touchesTop && area > w * half * 0.002 && meanEl < 40) for (const i of members) sky[i] = 0;
    id++;
  }
  return { w, h, sky, threshold: th, auto };
}

/** The sun's disc: the largest compact blob of blown-out pixels above the horizon. */
export function findSun(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): { u: number; v: number } | null {
  const half = Math.floor(h / 2);
  const hot = new Uint8Array(w * half);
  for (let i = 0; i < w * half; i++) if (Math.min(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) >= 250) hot[i] = 1;
  const seen = new Uint8Array(w * half);
  let best: { u: number; v: number; area: number } | null = null;
  for (let s = 0; s < w * half; s++) {
    if (!hot[s] || seen[s]) continue;
    const stack = [s];
    seen[s] = 1;
    let area = 0, su = 0, sv = 0, minR = Infinity, maxR = -Infinity;
    // Track columns relative to the seed so blobs across the left/right seam average correctly.
    const c0 = s % w;
    while (stack.length) {
      const i = stack.pop()!;
      const r = (i / w) | 0;
      const c = i - r * w;
      let dc = c - c0;
      if (dc > w / 2) dc -= w;
      if (dc < -w / 2) dc += w;
      area++;
      su += c0 + dc;
      sv += r;
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      for (const j of [r > 0 ? i - w : -1, r < half - 1 ? i + w : -1, r * w + ((c + 1) % w), r * w + ((c - 1 + w) % w)]) if (j >= 0 && hot[j] && !seen[j]) (seen[j] = 1), stack.push(j);
    }
    // Overexposed overcast sky is a huge blob, not a sun.
    if (area < 3 || area > w * h * 0.004 || maxR - minR > h * 0.08) continue;
    if (!best || area > best.area) best = { u: mod(su / area + 0.5, w), v: sv / area + 0.5, area };
  }
  return best ? { u: best.u, v: best.v } : null;
}

// ---------- geometry ----------

/** Pixel (u, v) for a true azimuth / elevation, given the heading of the image centre. */
export function azElToPixel(az: number, el: number, heading: number, w: number, h: number): [number, number] {
  return [mod((az - heading) / 360 + 0.5, 1) * w, ((90 - el) / 180) * h];
}
export function pixelToAzEl(u: number, v: number, heading: number, w: number, h: number): [number, number] {
  return [mod(heading + (u / w - 0.5) * 360, 360), 90 - (v / h) * 180];
}
/** Heading that puts the detected sun at the sun's true azimuth. */
export const headingFromSun = (u: number, w: number, trueAz: number) => mod(trueAz - (u / w - 0.5) * 360, 360);

/** Fraction of open sky in a ±1 px window around a sky direction. */
export function skyAt(m: SkyMask, az: number, el: number, heading: number): number {
  if (el <= 0) return 0;
  const [u, v] = azElToPixel(az, el, heading, m.w, m.h);
  const cu = Math.floor(u);
  const cv = Math.floor(v);
  let s = 0, n = 0;
  for (let dv = -1; dv <= 1; dv++) {
    const r = cv + dv;
    if (r < 0 || r >= m.h) continue;
    for (let du = -1; du <= 1; du++) {
      s += m.sky[r * m.w + mod(cu + du, m.w)];
      n++;
    }
  }
  return n ? s / n : 0;
}

export interface PhotoSun {
  /** Growing-season average hours of direct sun per day at the camera. */
  sunHours: number;
  maxSunHours: number;
  /** Hours of direct sun on the 21st of each month. */
  months: number[];
}

/** Count direct-sun hours by walking each day's sun path across the sky mask. */
export function photoSun(site: Site, m: SkyMask, heading: number, year = new Date().getFullYear()): PhotoSun {
  const day = (d: Date, step = 10) => {
    let sun = 0, max = 0;
    for (const s of daySamples(site, d, step)) {
      max += s.dtH;
      sun += s.dtH * skyAt(m, s.az, s.el, heading);
    }
    return { sun, max };
  };
  const dates = growingSeasonDates(site, year, 8);
  let sun = 0, max = 0;
  for (const d of dates) {
    const r = day(d);
    sun += r.sun;
    max += r.max;
  }
  const months = Array.from({ length: 12 }, (_, mo) => day(new Date(year, mo, 21, 12), 15).sun);
  return { sunHours: sun / dates.length, maxSunHours: max / dates.length, months };
}

/** Whether a photo's spot lies in a bed (with a little slack for where the tripod stood). */
export const photoInBed = (p: SkyPhoto, b: BedShape, slackFt = 1.5) => p.x != null && p.y != null && inBed(b, p.x, p.y, slackFt);
