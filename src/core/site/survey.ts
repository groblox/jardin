// "Survey my yard": turn open data into a reviewable draft of obstacles.
//  - Trees: crowns segmented from the Meta/WRI 1 m global canopy-height map.
//  - Buildings: OpenStreetMap footprints with height from tags (or a flagged default).
// Pure functions; the server fetches the raw data (see server/survey.ts). Draft ids are
// deterministic (so review edits survive re-alignment) — give accepted obstacles fresh uids.
import type { BuildingObstacle, Obstacle, Pt, Site, TreeObstacle } from '../model/types.ts';
import { canopyGroundM, canopyPxToLatLon, FT_PER_M, latLonToMap, type GeoAnchor } from './geo.ts';
import { pointInPolygon } from '../shared/polygon.ts';
import { inLot } from './lot.ts';

/** A rectangular window of the canopy-height raster (heights in whole metres, 0 = no canopy). */
export interface CanopyWindow {
  /** Global pixel coordinates of the window's top-left pixel. */
  row0: number;
  col0: number;
  rows: number;
  cols: number;
  heights: ArrayLike<number>;
  /** Tiles that had no data (outside coverage). */
  missingTiles?: string[];
}

/** /api/survey/canopy response. */
export interface CanopyFetch {
  row0: number;
  col0: number;
  rows: number;
  cols: number;
  /** base64 of uint8 heights in metres, row-major. */
  heights: string;
  groundM: number;
  tiles: string[];
  missingTiles: string[];
  downloadedBytes: number;
  attribution: string;
}

/** /api/survey/osm response. */
export interface OsmFetch {
  buildings: OsmWay[];
  trees: OsmTree[];
  endpoint: string;
  fetchedAt: string;
  attribution: string;
}

export interface Crown {
  /** Area-weighted centroid in window pixel coordinates (pixel centres at .5). */
  col: number;
  row: number;
  heightM: number;
  radiusM: number;
  areaM2: number;
  pixels: number;
}

export interface CrownOptions {
  /** Ignore canopy lower than this (shrubs, noise). */
  minTreeM?: number;
  /** Crowns stop growing below this fraction of their top height… */
  edgeFraction?: number;
  /** …or below this absolute height. */
  edgeMinM?: number;
  minAreaM2?: number;
}

/** Simple binary max-heap keyed by height. */
class MaxHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, val: number) {
    const k = this.k;
    const v = this.v;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] >= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop(): number {
    const k = this.k;
    const v = this.v;
    const top = v[0];
    const lk = k.pop()!;
    const lv = v.pop()!;
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && k[l] > k[m]) m = l;
        if (r < k.length && k[r] > k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Individual-tree crowns from a canopy-height grid: 3×3 smoothing → local maxima with a
 * height-scaled exclusion radius → marker-controlled watershed (descending flood) that stops
 * at the crown edge. Standard CHM tree-segmentation recipe, sized for 1 m data.
 */
export function extractCrowns(heights: ArrayLike<number>, cols: number, rows: number, groundM: number, opts: CrownOptions = {}): Crown[] {
  const minTree = opts.minTreeM ?? 3;
  const edgeFrac = opts.edgeFraction ?? 0.45;
  const edgeMin = opts.edgeMinM ?? 2;
  const minArea = opts.minAreaM2 ?? 4;
  const n = cols * rows;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = heights[i] >= 255 ? 0 : heights[i];

  const sm = new Float32Array(n);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      let s = 0;
      let k = 0;
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          // Centre counts double: keeps narrow conifer tops from being flattened away.
          const w = dr === 0 && dc === 0 ? 2 : 1;
          s += raw[rr * cols + cc] * w;
          k += w;
        }
      sm[r * cols + c] = s / k;
    }

  // Local maxima. Exclusion radius grows with height (taller trees → wider crowns).
  const seeds: number[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const h = sm[i];
      if (h < minTree) continue;
      const rad = Math.max(1, Math.round(Math.min(6, Math.max(1.5, 0.5 + 0.11 * h)) / groundM));
      let isMax = true;
      for (let dr = -rad; dr <= rad && isMax; dr++)
        for (let dc = -rad; dc <= rad; dc++) {
          if (!dr && !dc) continue;
          if (dr * dr + dc * dc > rad * rad) continue;
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          const j = rr * cols + cc;
          // Plateaus: the first pixel in scan order wins.
          if (sm[j] > h || (sm[j] === h && j < i)) {
            isMax = false;
            break;
          }
        }
      if (isMax) seeds.push(i);
    }

  // Marker-controlled watershed on the raw heights.
  const label = new Int32Array(n).fill(-1);
  const top: number[] = [];
  const heap = new MaxHeap();
  seeds.forEach((i, l) => {
    label[i] = l;
    top.push(raw[i]);
    heap.push(raw[i], i);
  });
  const sr = seeds.map((i) => Math.floor(i / cols));
  const sc = seeds.map((i) => i % cols);
  while (heap.size) {
    const i = heap.pop();
    const l = label[i];
    const r = Math.floor(i / cols);
    const c = i % cols;
    const floor = Math.max(edgeMin, edgeFrac * top[l]);
    // Crowns are rarely wider than ~0.6 × height; stops a seed flooding a whole woodland.
    const maxR = Math.max(3, 0.6 * top[l]) / groundM;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
      const j = rr * cols + cc;
      if (label[j] !== -1 || raw[j] < floor) continue;
      if (Math.hypot(rr - sr[l], cc - sc[l]) > maxR) continue;
      label[j] = l;
      heap.push(raw[j], j);
    }
  }

  const acc = seeds.map(() => ({ n: 0, sr: 0, sc: 0, max: 0 }));
  for (let i = 0; i < n; i++) {
    const l = label[i];
    if (l < 0) continue;
    const a = acc[l];
    a.n++;
    a.sr += Math.floor(i / cols) + 0.5;
    a.sc += (i % cols) + 0.5;
    a.max = Math.max(a.max, raw[i]);
  }
  const px = groundM * groundM;
  return acc
    .filter((a) => a.n * px >= minArea && a.max >= minTree)
    .map((a) => ({
      col: a.sc / a.n,
      row: a.sr / a.n,
      heightM: a.max,
      areaM2: a.n * px,
      radiusM: Math.sqrt((a.n * px) / Math.PI),
      pixels: a.n,
    }))
    .sort((a, b) => b.heightM - a.heightM);
}

// ---------- draft obstacles ----------

export interface DraftItem {
  obstacle: Obstacle;
  /** Inside the property rectangle (vs. a neighbour's tree/house that still casts shade). */
  onSite: boolean;
  /** Name of an existing obstacle this probably duplicates. */
  duplicateOf?: string;
  selected: boolean;
}

export interface OsmTree {
  lat: number;
  lon: number;
  tags: Record<string, string>;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const insideSite = (site: Site, x: number, y: number) => inLot(site, x, y);

function leafCycle(tags: Record<string, string>): boolean | undefined {
  if (tags.leaf_cycle === 'evergreen') return false;
  if (tags.leaf_cycle === 'deciduous' || tags.leaf_cycle === 'semi_deciduous') return true;
  if (tags.leaf_type === 'needleleaved') return false;
  if (tags.leaf_type === 'broadleaved') return true;
  return undefined;
}

/** Trees from canopy crowns; OSM tree nodes (if any) contribute species and leaf type. */
export function canopyToTrees(site: Site, win: CanopyWindow, anchor: GeoAnchor, osmTrees: OsmTree[] = [], opts: CrownOptions = {}): TreeObstacle[] {
  const centre = canopyPxToLatLon(win.col0 + win.cols / 2, win.row0 + win.rows / 2);
  const g = canopyGroundM(centre.lat);
  const crowns = extractCrowns(win.heights, win.cols, win.rows, g, opts);
  const osm = osmTrees.map((t) => ({ t, p: latLonToMap(site, t.lat, t.lon, anchor) }));
  return crowns.map((c, k) => {
    const ll = canopyPxToLatLon(win.col0 + c.col, win.row0 + c.row);
    const [x, y] = latLonToMap(site, ll.lat, ll.lon, anchor);
    // Source heights are whole metres; whole feet is already more precision than the data has.
    const heightFt = Math.round(c.heightM * FT_PER_M);
    const r = Math.round(Math.max(2, c.radiusM * FT_PER_M));
    const match = osm.find((o) => Math.hypot(o.p[0] - x, o.p[1] - y) <= r)?.t;
    const species = match?.tags['species:en'] ?? match?.tags.species ?? match?.tags.genus ?? match?.tags.taxon;
    const dec = match ? leafCycle(match.tags) : undefined;
    const notes = [`Height ${heightFt} ft from the 1 m canopy map (imagery ≈ 2018–20, typically ±7–10 ft, often low for tall trees)`];
    if (dec === undefined) notes.push('evergreen or deciduous?');
    return {
      id: `cm_${win.row0 + Math.floor(c.row)}_${win.col0 + Math.floor(c.col)}_${k}`,
      kind: 'tree',
      name: species ? species[0].toUpperCase() + species.slice(1) : insideSite(site, x, y) ? 'Tree' : "Neighbour's tree",
      x: round1(x),
      y: round1(y),
      canopyRadiusFt: r,
      heightFt,
      trunkHeightFt: Math.round(Math.min(heightFt - 2, Math.max(3, heightFt * 0.3))),
      deciduous: dec ?? true,
      source: 'canopy-map',
      review: notes.join(' · '),
    } satisfies TreeObstacle;
  });
}

export interface OsmWay {
  id: number;
  tags: Record<string, string>;
  geometry: { lat: number; lon: number }[];
}

/** Parse an OSM length tag ("12", "12 m", "40'", "40 ft", "12'6\"") to feet. */
export function parseOsmLengthFt(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const s = v.trim().toLowerCase().replace(',', '.');
  const ftIn = s.match(/^(\d+(?:\.\d+)?)\s*'\s*(?:(\d+(?:\.\d+)?)\s*")?$/);
  if (ftIn) return Number(ftIn[1]) + Number(ftIn[2] ?? 0) / 12;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(m|ft|feet)?$/);
  if (!m) return undefined;
  const n = Number(m[1]);
  return m[2] === 'ft' || m[2] === 'feet' ? n : n * FT_PER_M;
}

const SMALL = new Set(['garage', 'garages', 'shed', 'carport', 'hut', 'cabin', 'greenhouse', 'kiosk', 'roof']);
const TALL = new Set(['apartments', 'commercial', 'office', 'retail', 'industrial', 'warehouse', 'school', 'church', 'hospital', 'hotel']);
const LABEL: Record<string, string> = {
  house: 'House', detached: 'House', residential: 'House', semidetached_house: 'House', terrace: 'Row house', yes: 'Building',
  garage: 'Garage', garages: 'Garages', shed: 'Shed', carport: 'Carport', greenhouse: 'Greenhouse', apartments: 'Apartments',
};

/** Height (ft) to model a building as a flat prism, and how sure we are. */
export function osmBuildingHeight(tags: Record<string, string>): { heightFt: number; basis: string; known: boolean } {
  const h = parseOsmLengthFt(tags.height);
  if (h && h > 0) {
    // OSM height is to the roof ridge; the shadow of a pitched roof averages lower.
    const pitched = tags['roof:shape'] && tags['roof:shape'] !== 'flat';
    const roof = parseOsmLengthFt(tags['roof:height']);
    const ft = pitched && roof ? h - roof / 2 : h;
    return { heightFt: Math.round(ft), basis: 'OSM height tag', known: true };
  }
  const levels = Number(tags['building:levels']);
  if (levels > 0) {
    const roofLevels = Number(tags['roof:levels']) || 0;
    const roof = tags['roof:shape'] === 'flat' ? 2 : 5;
    return { heightFt: Math.round(levels * 10 + roofLevels * 5 + roof), basis: `${levels} storey${levels === 1 ? '' : 's'} in OSM`, known: true };
  }
  const b = tags.building ?? 'yes';
  if (SMALL.has(b)) return { heightFt: 10, basis: `default for a ${b}`, known: false };
  if (TALL.has(b)) return { heightFt: 35, basis: `default for ${b}`, known: false };
  return { heightFt: 25, basis: 'default for a 2-storey house', known: false };
}

export function osmToBuildings(site: Site, ways: OsmWay[], anchor: GeoAnchor): BuildingObstacle[] {
  const out: BuildingObstacle[] = [];
  for (const w of ways) {
    let pts: Pt[] = w.geometry.map((g) => latLonToMap(site, g.lat, g.lon, anchor)).map(([x, y]) => [round1(x), round1(y)] as Pt);
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts = pts.slice(0, -1);
    if (pts.length < 3) continue;
    const { heightFt, basis, known } = osmBuildingHeight(w.tags);
    const c = polygonCentroid(pts);
    const btype = w.tags.building === 'yes' && w.tags['addr:housenumber'] ? 'house' : (w.tags.building ?? 'yes');
    const kind = LABEL[btype] ?? w.tags.building[0].toUpperCase() + w.tags.building.slice(1).replace(/_/g, ' ');
    const name = w.tags.name ?? (insideSite(site, c[0], c[1]) ? kind : `Neighbour's ${kind.toLowerCase()}`) + (w.tags['addr:housenumber'] ? ` ${w.tags['addr:housenumber']}` : '');
    out.push({
      id: `osm_${w.id}`,
      kind: 'building',
      name,
      points: pts,
      heightFt,
      source: 'osm',
      review: known ? `Footprint from OpenStreetMap · height ${heightFt} ft (${basis})` : `Footprint from OpenStreetMap · height unknown — ${heightFt} ft is a ${basis.replace(/^default for /, 'guess for ')}`,
    });
  }
  return out;
}

export function polygonCentroid(pts: Pt[]): Pt {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    a += f;
    cx += (pts[j][0] + pts[i][0]) * f;
    cy += (pts[j][1] + pts[i][1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = pts.length;
    return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/** Rough position used for "is it on the site" and duplicate checks. */
export function obstacleCentre(o: Obstacle): Pt {
  if (o.kind === 'tree') return [o.x, o.y];
  if (o.kind === 'fence') return [(o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2];
  return polygonCentroid(o.points);
}

/** Does any part of the obstacle lie within `marginFt` of the property? */
function nearSite(site: Site, o: Obstacle, marginFt: number): boolean {
  const pts: Pt[] = o.kind === 'building' ? o.points : o.kind === 'tree' ? [[o.x, o.y]] : [[o.x1, o.y1], [o.x2, o.y2]];
  const pad = marginFt + (o.kind === 'tree' ? o.canopyRadiusFt : 0);
  return pts.some(([x, y]) => x >= -pad && y >= -pad && x <= site.widthFt + pad && y <= site.depthFt + pad);
}

/**
 * Turn imported obstacles into a review list: flag ones that match something already drawn
 * (not selected by default), and drop ones too far away to matter.
 */
export function buildDraft(site: Site, imported: Obstacle[], marginFt: number): DraftItem[] {
  const existing = site.obstacles;
  return imported
    .filter((o) => nearSite(site, o, marginFt))
    .map((o) => {
      const [cx, cy] = obstacleCentre(o);
      let dup: Obstacle | undefined;
      if (o.kind === 'tree') {
        dup = existing.find((e) => e.kind === 'tree' && Math.hypot(e.x - cx, e.y - cy) <= Math.max(6, 0.6 * Math.max(e.canopyRadiusFt, o.canopyRadiusFt)));
      } else if (o.kind === 'building') {
        dup = existing.find((e) => {
          if (e.kind !== 'building') return false;
          const [ex, ey] = polygonCentroid(e.points);
          return pointInPolygon(cx, cy, e.points) || pointInPolygon(ex, ey, o.points);
        });
      }
      return { obstacle: o, onSite: insideSite(site, cx, cy), duplicateOf: dup?.name, selected: !dup };
    });
}
