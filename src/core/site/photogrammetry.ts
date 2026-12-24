// Single-view metrology from an oblique photo (e.g. Google Earth 3D at 35–65° tilt).
//
// The user matches ≥ 4 ground-level points between the photo and the (feet-scaled) map. That
// fixes the ground-plane homography H. Assuming square pixels, zero skew and the principal
// point at the image centre, H also yields the focal length and the full camera P = K[R|t]
// (Zhang's plane-based calibration, single-view form). With P known, a clicked base (on the
// ground) and top pixel give an object's height in feet. The tilt angle is never needed.
//
// World frame: X = map x, Y = −map y (so X, Y, Z-up is right-handed), Z up, all in feet.
// Image frame: pixels relative to the image centre, v pointing down.

export type Vec2 = [number, number];
type M3 = number[]; // row-major 3×3

export interface GroundPair {
  /** Photo pixel (original image coordinates, origin top-left). */
  px: Vec2;
  /** Map position in feet. */
  map: Vec2;
}

export interface Camera {
  ok: true;
  imageW: number;
  imageH: number;
  focalPx: number;
  /** 3×4 projection in centred pixel coordinates, row-major. */
  P: number[];
  /** Ground homography (world X,Y,1 → centred pixels). */
  H: M3;
  /** Camera position in map feet and height above ground (ft). */
  position: { x: number; y: number; heightFt: number };
  /** Angle of the view direction below the horizon (90 = straight down). */
  lookDownDeg: number;
  /** RMS reprojection error of the ground pairs, pixels. */
  rmsPx: number;
  residualsPx: number[];
  /** How the focal length was obtained and how well the two estimates agreed (ratio ≥ 1). */
  focalAgreement: number;
}

export interface CameraFailure {
  ok: false;
  reason: string;
}

const det3 = (m: M3) =>
  m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);

export function inv3(m: M3): M3 {
  const d = det3(m);
  const r = [
    m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
    m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
    m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
  ];
  return r.map((v) => v / d);
}

const mul3 = (a: M3, b: M3): M3 => {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
};

export const applyH = (H: M3, x: number, y: number): Vec2 => {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
};

/** Eigen-decomposition of a symmetric matrix (cyclic Jacobi). Returns the eigenvector of the smallest eigenvalue. */
function smallestEigenvector(A: number[][]): number[] {
  const n = A.length;
  const a = A.map((r) => r.slice());
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] * a[p][q];
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-300) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
  }
  let best = 0;
  for (let i = 1; i < n; i++) if (a[i][i] < a[best][best]) best = i;
  return v.map((row) => row[best]);
}

/** Hartley normalisation: centroid to origin, mean distance √2. */
function normaliser(pts: Vec2[]): M3 {
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p[0], 0) / n;
  const cy = pts.reduce((s, p) => s + p[1], 0) / n;
  const d = pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / n || 1;
  const k = Math.SQRT2 / d;
  return [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1];
}

/** Normalised DLT homography mapping src → dst (least squares for > 4 points). */
export function homography(src: Vec2[], dst: Vec2[]): M3 {
  const Ts = normaliser(src);
  const Td = normaliser(dst);
  const s = src.map(([x, y]) => applyH(Ts, x, y));
  const d = dst.map(([x, y]) => applyH(Td, x, y));
  const AtA = Array.from({ length: 9 }, () => new Array(9).fill(0));
  const addRow = (r: number[]) => {
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) AtA[i][j] += r[i] * r[j];
  };
  s.forEach(([x, y], i) => {
    const [u, v] = d[i];
    addRow([-x, -y, -1, 0, 0, 0, u * x, u * y, u]);
    addRow([0, 0, 0, -x, -y, -1, v * x, v * y, v]);
  });
  const hn = smallestEigenvector(AtA);
  const H = mul3(inv3(Td), mul3(hn, Ts));
  const k = H[8] || 1;
  return H.map((x) => x / k);
}

const sub = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const norm = (a: number[]) => Math.sqrt(dot(a, a));
const scale = (a: number[], k: number) => a.map((x) => x * k);
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Area of the convex-ish spread of points relative to their bounding box — guards against near-collinear picks. */
function spreadOk(pts: Vec2[]): boolean {
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p[0], 0) / n;
  const cy = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of pts) {
    sxx += (x - cx) ** 2;
    syy += (y - cy) ** 2;
    sxy += (x - cx) * (y - cy);
  }
  const tr = sxx + syy;
  const disc = Math.sqrt(Math.max(0, (sxx - syy) ** 2 + 4 * sxy * sxy));
  const minor = (tr - disc) / 2;
  const major = (tr + disc) / 2;
  return major > 0 && minor / major > 0.01;
}

export function solveCamera(pairs: GroundPair[], imageW: number, imageH: number): Camera | CameraFailure {
  if (pairs.length < 4) return { ok: false, reason: `Need at least 4 matched ground points (have ${pairs.length}).` };
  const world: Vec2[] = pairs.map((p) => [p.map[0], -p.map[1]]);
  const img: Vec2[] = pairs.map((p) => [p.px[0] - imageW / 2, p.px[1] - imageH / 2]);
  if (!spreadOk(world) || !spreadOk(img)) return { ok: false, reason: 'The points are almost in a line. Spread them out — e.g. the corners of the house and the far corners of the yard.' };
  const H = homography(world, img);
  const h1 = [H[0], H[3], H[6]];
  const h2 = [H[1], H[4], H[7]];
  const h3 = [H[2], H[5], H[8]];

  // Two closed-form focal estimates (orthogonality and equal norm of r1, r2).
  const ests: { f2: number; w: number }[] = [];
  const den1 = h1[2] * h2[2];
  const f2a = -(h1[0] * h2[0] + h1[1] * h2[1]) / den1;
  const den2 = h1[2] ** 2 - h2[2] ** 2;
  const f2b = -(h1[0] ** 2 + h1[1] ** 2 - h2[0] ** 2 - h2[1] ** 2) / den2;
  // Weight each by how far its denominator is from degenerate (relative to the image scale).
  const s0 = Math.max(norm(h1.slice(0, 2)), norm(h2.slice(0, 2)));
  if (Number.isFinite(f2a) && f2a > 0) ests.push({ f2: f2a, w: Math.abs(den1) });
  if (Number.isFinite(f2b) && f2b > 0) ests.push({ f2: f2b, w: Math.abs(den2) });
  if (!ests.length) return { ok: false, reason: 'Could not recover the camera. Use an oblique view (tilted 30–70°) rather than straight down, and check the point matches.' };
  const wsum = ests.reduce((s, e) => s + e.w, 0);
  const f = Math.sqrt(ests.reduce((s, e) => s + e.f2 * e.w, 0) / wsum);
  const focalAgreement = ests.length === 2 ? Math.sqrt(Math.max(ests[0].f2, ests[1].f2) / Math.min(ests[0].f2, ests[1].f2)) : Infinity;
  const maxDim = Math.max(imageW, imageH);
  if (!(f > 0.2 * maxDim && f < 50 * maxDim) || !Number.isFinite(s0)) {
    return { ok: false, reason: 'The view is too close to straight-down (or the matches disagree) to measure heights. Tilt the 3D view to 35–65° and re-match.' };
  }

  const Kinv = (h: number[]) => [h[0] / f, h[1] / f, h[2]];
  const k1 = Kinv(h1);
  const k2 = Kinv(h2);
  let lambda = 2 / (norm(k1) + norm(k2));
  // Points must be in front of the camera.
  const tz = Kinv(h3)[2];
  if (tz * lambda < 0) lambda = -lambda;
  let r1 = scale(k1, lambda);
  let r2 = scale(k2, lambda);
  const t = scale(Kinv(h3), lambda);
  // Re-orthonormalise (noise makes r1, r2 slightly non-orthogonal).
  r1 = scale(r1, 1 / norm(r1));
  r2 = sub(r2, scale(r1, dot(r1, r2)));
  r2 = scale(r2, 1 / norm(r2));
  const r3 = cross(r1, r2);
  // R has columns r1 r2 r3, so the camera centre C = −Rᵀt = −[r1·t, r2·t, r3·t] (world feet).
  const Cw = [-dot(r1, t), -dot(r2, t), -dot(r3, t)];
  if (Cw[2] <= 0) return { ok: false, reason: 'The solved camera ends up below the ground — the photo may be mirrored, or a point is matched to the wrong spot.' };

  // P = K [r1 r2 r3 t]
  const cols = [r1, r2, r3, t];
  const P: number[] = [];
  for (let row = 0; row < 3; row++) for (const c of cols) P.push(row < 2 ? f * c[row] : c[row]);
  // Optical axis in world = third row of R = [r1[2], r2[2], r3[2]].
  const axis = [r1[2], r2[2], r3[2]];
  const lookDownDeg = (Math.asin(Math.max(-1, Math.min(1, -axis[2] / norm(axis)))) * 180) / Math.PI;
  // Near-nadir views make the focal length (and so every height) hinge on tiny perspective
  // terms that click noise swamps — even when exact synthetic data would still solve.
  if (lookDownDeg > 80) return { ok: false, reason: `This view looks almost straight down (${lookDownDeg.toFixed(0)}°), so heights can't be measured reliably. Tilt the 3D view to 35–65°.` };

  const residualsPx = pairs.map((p, i) => {
    const [u, v] = project(P, world[i][0], world[i][1], 0);
    return Math.hypot(u - img[i][0], v - img[i][1]);
  });
  const rmsPx = Math.sqrt(residualsPx.reduce((s, r) => s + r * r, 0) / residualsPx.length);
  return {
    ok: true,
    imageW,
    imageH,
    focalPx: f,
    P,
    H,
    position: { x: Cw[0], y: -Cw[1], heightFt: Cw[2] },
    lookDownDeg,
    rmsPx,
    residualsPx,
    focalAgreement,
  };
}

/** Project a world point (X, Y, Z) to centred pixels. */
function project(P: number[], X: number, Y: number, Z: number): Vec2 {
  const w = P[8] * X + P[9] * Y + P[10] * Z + P[11];
  return [(P[0] * X + P[1] * Y + P[2] * Z + P[3]) / w, (P[4] * X + P[5] * Y + P[6] * Z + P[7]) / w];
}

/** Photo pixel (original coordinates) of a map point at height zFt. */
export function mapToPhoto(cam: Camera, x: number, y: number, zFt: number): Vec2 {
  const [u, v] = project(cam.P, x, -y, zFt);
  return [u + cam.imageW / 2, v + cam.imageH / 2];
}

/** Where a photo pixel lands on the ground, in map feet. */
export function photoToGround(cam: Camera, px: Vec2): Vec2 {
  const [X, Y] = applyH(inv3(cam.H), px[0] - cam.imageW / 2, px[1] - cam.imageH / 2);
  return [X, -Y];
}

/**
 * Height (ft) of the point seen at `topPx`, standing vertically over the ground point `base`
 * (map feet). Least squares over both image equations.
 */
export function heightAt(cam: Camera, base: Vec2, topPx: Vec2): number {
  const P = cam.P;
  const X = base[0];
  const Y = -base[1];
  const u = topPx[0] - cam.imageW / 2;
  const v = topPx[1] - cam.imageH / 2;
  // Row r of P·[X,Y,Z,1] = a_r Z + b_r
  const a = [P[2], P[6], P[10]];
  const b = [0, 1, 2].map((r) => P[r * 4] * X + P[r * 4 + 1] * Y + P[r * 4 + 3]);
  const c1 = u * a[2] - a[0];
  const d1 = b[0] - u * b[2];
  const c2 = v * a[2] - a[1];
  const d2 = b[1] - v * b[2];
  return (c1 * d1 + c2 * d2) / (c1 * c1 + c2 * c2);
}

/** Shadow-ratio method on one top-down photo: h = h_ref × L / L_ref (same photo, flat ground). */
export function heightFromShadow(refHeightFt: number, refShadowLen: number, shadowLen: number): number {
  return refShadowLen > 0 ? (refHeightFt * shadowLen) / refShadowLen : NaN;
}
