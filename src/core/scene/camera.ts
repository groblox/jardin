// Where to stand to see the yard. Positions are in scene feet: x right and z down the map, both from the
// middle of the lot, y up.
import type { Site } from '../model/types.ts';
import { DEG, clamp } from '../shared/util.ts';
import { sunPosition } from '../sun/solar.ts';

export type Vec3 = [number, number, number];
export type CameraView = 'corner' | 'top' | 'north' | 'east' | 'south' | 'west' | 'sun';

export interface CameraPose {
  position: Vec3;
  target: Vec3;
}

export const CAMERA_VIEWS: { id: CameraView; label: string }[] = [
  { id: 'corner', label: 'From the corner' },
  { id: 'top', label: 'From above' },
  { id: 'south', label: 'From the south' },
  { id: 'west', label: 'From the west' },
  { id: 'north', label: 'From the north' },
  { id: 'east', label: 'From the east' },
  { id: 'sun', label: 'From the sun' },
];

export const FOV_DEG = 42;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vec3): Vec3 => {
  const n = Math.hypot(...v) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Unit vector towards a compass bearing and height above the horizon, with the map turned as the site says. */
export function towards(northDeg: number, bearingDeg: number, elevationDeg: number): Vec3 {
  const b = (bearingDeg + northDeg) * DEG;
  const e = elevationDeg * DEG;
  return [Math.sin(b) * Math.cos(e), Math.sin(e), -Math.cos(b) * Math.cos(e)];
}

/** The compass bearing the camera looks along, for the compass in the corner of the view. */
export function lookBearing(pose: CameraPose, northDeg: number): number {
  const dx = pose.target[0] - pose.position[0];
  const dz = pose.target[2] - pose.position[2];
  return ((Math.atan2(dx, -dz) / DEG - northDeg) % 360 + 360) % 360;
}

const BEARING = { north: 0, east: 90, south: 180, west: 270 } as const;

function direction(site: Pick<Site, 'lat' | 'lon' | 'northDeg'>, view: CameraView, at: Date): Vec3 | null {
  if (view === 'top') return unit([0, 1, 0.002]); // a hair off vertical keeps the top of the map at the top of the screen
  if (view === 'corner') return unit([-0.6, 1.05, 0.85]);
  if (view === 'sun') {
    const p = sunPosition(at, site.lat, site.lon);
    return p.elevation > 0.5 ? towards(site.northDeg, p.azimuth, p.elevation) : null;
  }
  return towards(site.northDeg, BEARING[view], 28);
}

/** Corners of the box around the lot and everything standing on it. */
export function lotCorners(widthFt: number, depthFt: number, heightFt: number): Vec3[] {
  const x = widthFt / 2;
  const z = depthFt / 2;
  return [0, heightFt].flatMap((y): Vec3[] => [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]]);
}

/** Where a point lands in the picture: -1 to 1 across and up, or null behind the camera. */
export function project(pose: CameraPose, aspect: number, p: Vec3): [number, number] | null {
  const back = unit([pose.position[0] - pose.target[0], pose.position[1] - pose.target[1], pose.position[2] - pose.target[2]]);
  const right = unit(cross([0, 1, 0], back));
  const up = cross(back, right);
  const rel: Vec3 = [p[0] - pose.position[0], p[1] - pose.position[1], p[2] - pose.position[2]];
  const depth = -dot(rel, back);
  if (depth <= 0) return null;
  const t = Math.tan((FOV_DEG * DEG) / 2);
  return [dot(rel, right) / (depth * t * aspect), dot(rel, up) / (depth * t)];
}

/**
 * The pose for a view, near enough that the lot fills the picture and far enough that all of it is in.
 * Null for "from the sun" when the sun is down.
 */
export function cameraPose(site: Pick<Site, 'lat' | 'lon' | 'northDeg' | 'widthFt' | 'depthFt'>, heightFt: number, view: CameraView, aspect: number, at: Date): CameraPose | null {
  const back = direction(site, view, at);
  if (!back) return null;
  const target: Vec3 = [0, Math.min(heightFt, 12) / 3, 0];
  const right = unit(cross([0, 1, 0], back));
  const up = cross(back, right);
  const tanV = Math.tan((FOV_DEG * DEG) / 2);
  const tanH = tanV * clamp(aspect, 0.2, 5);
  let distance = 10;
  for (const c of lotCorners(site.widthFt, site.depthFt, view === 'top' ? 0 : heightFt)) {
    const rel: Vec3 = [c[0] - target[0], c[1] - target[1], c[2] - target[2]];
    distance = Math.max(distance, dot(rel, back) + Math.abs(dot(rel, right)) / tanH, dot(rel, back) + Math.abs(dot(rel, up)) / tanV);
  }
  distance *= 1.04;
  return { position: [target[0] + back[0] * distance, target[1] + back[1] * distance, target[2] + back[2] * distance], target };
}
