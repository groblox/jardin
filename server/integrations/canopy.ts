// Canopy heights: the Meta/WRI global 1 m canopy-height map (CC BY 4.0), one BigTIFF per zoom-9 quadkey,
// stripped one row per strip, deflate + horizontal predictor, uint8 metres. Only the bytes for the yard are
// fetched, with HTTP range requests.
import { inflateSync } from 'node:zlib';
import { CANOPY_TILE_PX, canopyGroundM, latLonToCanopyPx, tileQuadkey } from '../../src/core/site/geo.ts';
import type { CanopyFetch } from '../../src/core/site/survey.ts';
import { HttpError, badGateway, messageOf } from '../http/errors.ts';
import type { JsonFiles } from '../storage/files.ts';
import { UA } from './openstreetmap.ts';

interface TiffMeta {
  width: number;
  height: number;
  offsetsAt: number;
  countsAt: number;
  predictor: number;
  compression: number;
  scaleX: number;
  tieX: number;
  tieY: number;
}

export function createCanopyMap({ base, files, fetchFn }: { base: string; files: JsonFiles; fetchFn: typeof fetch }) {
  async function range(url: string, start: number, length: number): Promise<Buffer> {
    const res = await fetchFn(url, { headers: { Range: `bytes=${start}-${start + length - 1}`, 'User-Agent': UA }, signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (!res) throw badGateway('The canopy map is unreachable right now. Try again in a minute.');
    if (res.status === 403 || res.status === 404) throw new HttpError(404, 'missing');
    if (res.status !== 206 && res.status !== 200) throw new HttpError(502, `Canopy map HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    // A server that ignores Range sends the whole file; slice so callers can rely on offsets.
    return res.status === 200 ? buf.subarray(start, start + length) : buf;
  }

  const metaCache = new Map<string, Promise<TiffMeta>>();

  /** Parse the BigTIFF header + first IFD (two small range reads). */
  function tiffMeta(url: string): Promise<TiffMeta> {
    let p = metaCache.get(url);
    if (!p) {
      p = (async () => {
        const h = await range(url, 0, 16);
        if (h.toString('latin1', 0, 2) !== 'II' || h.readUInt16LE(2) !== 43) throw new HttpError(502, 'Canopy tile is not a little-endian BigTIFF');
        const ifd = Number(h.readBigUInt64LE(8));
        const n = Number((await range(url, ifd, 8)).readBigUInt64LE(0));
        const entries = await range(url, ifd + 8, n * 20);
        const tag = new Map<number, { type: number; count: number; raw: Buffer }>();
        for (let i = 0; i < n; i++) {
          const e = entries.subarray(i * 20, i * 20 + 20);
          tag.set(e.readUInt16LE(0), { type: e.readUInt16LE(2), count: Number(e.readBigUInt64LE(4)), raw: e.subarray(12, 20) });
        }
        const inline = (id: number, d = 0) => {
          const t = tag.get(id);
          if (!t) return d;
          return t.type === 3 ? t.raw.readUInt16LE(0) : t.type === 4 ? t.raw.readUInt32LE(0) : Number(t.raw.readBigUInt64LE(0));
        };
        const ptr = (id: number) => {
          const t = tag.get(id);
          if (!t) throw new HttpError(502, `Canopy tile lacks TIFF tag ${id}`);
          return Number(t.raw.readBigUInt64LE(0));
        };
        for (const id of [273, 279]) if (tag.get(id)?.type !== 16) throw new HttpError(502, 'Unexpected strip table type in canopy tile');
        if (inline(322)) throw new HttpError(502, 'Canopy tile is tiled, expected strips');
        if (inline(278) !== 1) throw new HttpError(502, 'Expected one row per strip');
        const scale = await range(url, ptr(33550), 24);
        const tie = await range(url, ptr(33922), 48);
        return {
          width: inline(256),
          height: inline(257),
          offsetsAt: ptr(273),
          countsAt: ptr(279),
          compression: inline(259, 1),
          predictor: inline(317, 1),
          scaleX: scale.readDoubleLE(0),
          tieX: tie.readDoubleLE(24),
          tieY: tie.readDoubleLE(32),
        };
      })();
      p.catch(() => metaCache.delete(url));
      metaCache.set(url, p);
    }
    return p;
  }

  /** Read rows r0..r0+nr-1, cols c0..c0+nc-1 of one tile (tile-local pixel coordinates). */
  async function readTileWindow(url: string, r0: number, nr: number, c0: number, nc: number): Promise<{ data: Uint8Array; bytes: number }> {
    const m = await tiffMeta(url);
    if (m.compression !== 8 && m.compression !== 32946) throw new HttpError(502, `Unsupported canopy compression ${m.compression}`);
    const offs = await range(url, m.offsetsAt + 8 * r0, 8 * nr);
    const cnts = await range(url, m.countsAt + 8 * r0, 8 * nr);
    const strips = Array.from({ length: nr }, (_, k) => ({ off: Number(offs.readBigUInt64LE(8 * k)), cnt: Number(cnts.readBigUInt64LE(8 * k)) }));
    const total = strips.reduce((s, x) => s + x.cnt, 0);
    const lo = Math.min(...strips.map((s) => s.off));
    const hi = Math.max(...strips.map((s) => s.off + s.cnt));
    const out = new Uint8Array(nr * nc);
    const decode = (buf: Buffer, k: number) => {
      const v = inflateSync(buf);
      if (m.predictor === 2) for (let i = 1; i < v.length; i++) v[i] = (v[i] + v[i - 1]) & 255;
      out.set(v.subarray(c0, c0 + nc), k * nc);
    };
    if (hi - lo <= total * 1.5) {
      // Strips are stored in order: one request for the whole block.
      const block = await range(url, lo, hi - lo);
      strips.forEach((s, k) => decode(block.subarray(s.off - lo, s.off - lo + s.cnt), k));
    } else {
      for (let k = 0; k < nr; k += 8) await Promise.all(strips.slice(k, k + 8).map(async (s, j) => decode(await range(url, s.off, s.cnt), k + j)));
    }
    return { data: out, bytes: total };
  }

  async function getCanopy(lat: number, lon: number, radiusM: number): Promise<CanopyFetch> {
    if (Math.abs(lat) > 80) throw new HttpError(400, 'Latitude out of range for the canopy map');
    radiusM = Math.min(250, Math.max(10, radiusM));
    const key = `canopy-${lat.toFixed(5)}_${lon.toFixed(5)}_${Math.round(radiusM)}.json`;
    const cached = await files.read<CanopyFetch | null>(key, null);
    if (cached) return cached;

    const half = Math.ceil(radiusM / canopyGroundM(lat));
    const c = latLonToCanopyPx(lat, lon);
    const row0 = Math.floor(c.row) - half;
    const col0 = Math.floor(c.col) - half;
    const n = 2 * half + 1;
    const heights = new Uint8Array(n * n);
    const tiles: string[] = [];
    const missing: string[] = [];
    let bytes = 0;
    // The window may straddle up to four tiles.
    for (let ty = row0 >> 16; ty <= (row0 + n - 1) >> 16; ty++)
      for (let tx = col0 >> 16; tx <= (col0 + n - 1) >> 16; tx++) {
        const q = tileQuadkey(tx, ty);
        const rs = Math.max(row0, ty * CANOPY_TILE_PX);
        const re = Math.min(row0 + n, (ty + 1) * CANOPY_TILE_PX);
        const cs = Math.max(col0, tx * CANOPY_TILE_PX);
        const ce = Math.min(col0 + n, (tx + 1) * CANOPY_TILE_PX);
        try {
          const url = `${base}${q}.tif`;
          const meta = await tiffMeta(url);
          // Sanity check our global pixel grid against the file's own georeferencing.
          const expectX = tx * CANOPY_TILE_PX * meta.scaleX - Math.PI * 6378137;
          if (Math.abs(expectX - meta.tieX) > meta.scaleX) throw new HttpError(502, `Canopy tile ${q} georeference mismatch`);
          const w = await readTileWindow(url, rs - ty * CANOPY_TILE_PX, re - rs, cs - tx * CANOPY_TILE_PX, ce - cs);
          for (let r = 0; r < re - rs; r++) heights.set(w.data.subarray(r * (ce - cs), (r + 1) * (ce - cs)), (rs - row0 + r) * n + (cs - col0));
          bytes += w.bytes;
          tiles.push(q);
        } catch (e) {
          if (messageOf(e) !== 'missing') throw e;
          missing.push(q);
        }
      }
    const out: CanopyFetch = {
      row0, col0, rows: n, cols: n,
      heights: Buffer.from(heights).toString('base64'),
      groundM: canopyGroundM(lat),
      tiles, missingTiles: missing, downloadedBytes: bytes,
      attribution: 'Canopy height: Meta & World Resources Institute, High Resolution Canopy Height Maps (CC BY 4.0)',
    };
    await files.write(key, out);
    return out;
  }

  return getCanopy;
}
