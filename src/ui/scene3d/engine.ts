// The 3D view of the yard. It is told what changed and draws a frame when something did; it knows nothing of
// React, and works nothing out about the sun itself: the shade it shows is the shade the maps show.
import {
  BufferGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight, Group, HemisphereLight, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, PerspectiveCamera,
  Plane, PlaneGeometry, Raycaster, Scene, ShapeGeometry, SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, type BufferAttribute, type Sprite,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Pt } from '../../core/model/types.ts';
import { FOV_DEG, type CameraPose, type Vec3 } from '../../core/scene/camera.ts';
import { sceneHeight, type SceneModel } from '../../core/scene/scene.ts';
import { clamp, DEG } from '../../core/shared/util.ts';
import type { ThingRef } from '../../core/site/edit.ts';
import { placeLabels } from '../../core/site/labels.ts';
import { Resources } from './resources.ts';
import { groundShape, nameTag, SolidBuilder } from './solids.ts';

/** Where the sun is, and its path through the day, as directions from the middle of the lot. */
export interface SunPosition {
  now: Vec3 | null;
  path: Vec3[];
}

export interface EngineEvents {
  onCamera: (pose: CameraPose) => void;
  /** Someone moved the camera by hand. */
  onTaken: () => void;
  /** The browser took the graphics away. */
  onLost: () => void;
}

const SKY = { day: new Color('#cfe0ea'), dusk: new Color('#4b5870') };
const MOVE_MS = 450;

export class SceneEngine {
  readonly canvas: HTMLCanvasElement;
  #renderer: WebGLRenderer;
  #events: EngineEvents;
  #scene = new Scene();
  #camera = new PerspectiveCamera(FOV_DEG, 1, 0.5, 5000);
  #controls: OrbitControls;
  #light = new DirectionalLight('#fff3da', 2.2);
  #ambient = new HemisphereLight('#dfeaf5', '#7d7a66', 1.6);

  #solids = { group: new Group(), res: new Resources() };
  #ground = { group: new Group(), res: new Resources() };
  #shade = { group: new Group(), res: new Resources() };
  #sun = { group: new Group(), res: new Resources() };
  #mark = { group: new Group(), res: new Resources() };

  #model: SceneModel | null = null;
  #selected: string | null = null;
  #frame = 0;
  #flight: { from: CameraPose; to: CameraPose; start: number } | null = null;
  #raycaster = new Raycaster();
  #ball: Mesh | null = null;
  #tags: Sprite[] = [];

  /** Throws when the browser can't draw 3D. */
  constructor(events: EngineEvents) {
    this.#events = events;
    this.canvas = document.createElement('canvas');
    const context = this.canvas.getContext('webgl2', { antialias: true });
    if (!context) throw new Error('No WebGL');
    this.#renderer = new WebGLRenderer({ canvas: this.canvas, context });
    this.#renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.canvas.dataset.frames = '0';
    this.canvas.addEventListener('webglcontextlost', this.#lost);
    this.#controls = new OrbitControls(this.#camera, this.canvas);
    this.#controls.maxPolarAngle = 88 * DEG;
    this.#controls.addEventListener('change', this.#cameraMoved);
    this.#controls.addEventListener('start', this.#takeOver);
    for (const part of [this.#ground, this.#shade, this.#solids, this.#sun, this.#mark]) this.#scene.add(part.group);
    this.#scene.add(this.#light, this.#ambient);
    this.#scene.background = SKY.day;
  }

  setSize(width: number, height: number): void {
    if (!width || !height) return;
    this.#renderer.setSize(width, height, false);
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
    this.#invalidate();
  }

  setScene(model: SceneModel): void {
    this.#model = model;
    const { group, res } = this.#solids;
    res.clear(group);
    group.add(...new SolidBuilder(res, model, this.#invalidate).build());
    this.#tags = [];
    for (const bed of model.beds) {
      const tag = nameTag(res, bed.name);
      tag.position.set(bed.x - model.widthFt / 2, bed.heightFt + 2.2, bed.y - model.depthFt / 2);
      this.#tags.push(tag);
      group.add(tag);
    }
    const size = Math.max(model.widthFt, model.depthFt);
    this.#controls.minDistance = 4;
    this.#controls.maxDistance = size * 5;
    this.select(this.#selected);
  }

  /** The bare ground, as a picture of the lot. */
  setGround(picture: HTMLCanvasElement, around: string): void {
    const model = this.#model;
    if (!model) return;
    const { group, res } = this.#ground;
    res.clear(group);
    const far = Math.max(model.widthFt, model.depthFt) * 4;
    const beyond = new Mesh(res.keep(new CircleGeometry(far, 48)), res.keep(new MeshBasicMaterial({ color: around })));
    beyond.rotation.x = -Math.PI / 2;
    beyond.position.y = -0.12;
    const lot = new Mesh(this.#lotGeometry(res), res.keep(new MeshBasicMaterial({ map: this.#texture(res, picture) })));
    lot.rotation.x = -Math.PI / 2;
    group.add(beyond, lot);
    this.#invalidate();
  }

  /** The sun or shade over the lot, mostly see-through; it is laid over the ground and the top of each bed. */
  setShade(picture: HTMLCanvasElement | null): void {
    const { group, res } = this.#shade;
    const model = this.#model;
    res.clear(group);
    if (model && picture) {
      const material = res.keep(new MeshBasicMaterial({ map: this.#texture(res, picture), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      const ground = new Mesh(this.#lotGeometry(res), material);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = 0.04;
      group.add(ground);
      for (const bed of model.beds) {
        const top = new Mesh(res.keep(new PlaneGeometry(bed.widthFt, bed.lengthFt)), material);
        top.rotation.set(-Math.PI / 2, 0, -bed.rotDeg * DEG);
        top.position.set(bed.x - model.widthFt / 2, bed.heightFt + 0.06, bed.y - model.depthFt / 2);
        top.updateMatrix();
        this.#mapToLot(top.geometry, (v) => v.applyMatrix4(top.matrix), model);
        group.add(top);
      }
    }
    this.#invalidate();
  }

  setSun({ now, path }: SunPosition): void {
    const { group, res } = this.#sun;
    res.clear(group);
    this.#ball = null;
    const model = this.#model;
    if (!model) return;
    const far = Math.max(model.widthFt, model.depthFt, sceneHeight(model)) * 0.95;
    if (path.length > 1) {
      const line = new BufferGeometry().setFromPoints(path.map((d) => new Vector3(...d).multiplyScalar(far)));
      group.add(new Line(res.keep(line), res.keep(new LineBasicMaterial({ color: '#e0a020', transparent: true, opacity: 0.75 }))));
    }
    if (now) {
      const ball = new Mesh(res.keep(new SphereGeometry(far * 0.035, 20, 14)), res.keep(new MeshBasicMaterial({ color: '#ffc533' })));
      ball.position.set(...now).multiplyScalar(far);
      group.add(ball);
      this.#ball = ball;
      this.#light.position.set(...now);
    }
    // Low sun is weaker and the sky dims with it.
    const height = now ? clamp(now[1] * 4, 0, 1) : 0;
    this.#light.intensity = 2.2 * height;
    this.#ambient.intensity = 0.7 + 0.9 * height;
    this.#scene.background = SKY.dusk.clone().lerp(SKY.day, height);
    this.#invalidate();
  }

  select(id: string | null): void {
    this.#selected = id;
    const { group, res } = this.#mark;
    res.clear(group);
    const outline = id && this.#model ? new SolidBuilder(res, this.#model, this.#invalidate).highlight(id) : null;
    if (outline) group.add(outline);
    this.#invalidate();
  }

  setCamera(pose: CameraPose, animate: boolean): void {
    const from = this.pose();
    if (animate) this.#flight = { from, to: pose, start: performance.now() };
    else {
      this.#flight = null;
      this.#place(pose);
    }
    this.#invalidate();
  }

  pose(): CameraPose {
    return { position: this.#camera.position.toArray() as Vec3, target: this.#controls.target.toArray() as Vec3 };
  }

  /** Move closer (below 1) or away, or round the yard, as the buttons and arrow keys do. */
  orbit({ zoom = 1, turnDeg = 0, tiltDeg = 0 }: { zoom?: number; turnDeg?: number; tiltDeg?: number }): void {
    this.#takeOver();
    const { target, minDistance, maxDistance, maxPolarAngle } = this.#controls;
    const offset = this.#camera.position.clone().sub(target);
    const distance = clamp(offset.length() * zoom, minDistance, maxDistance);
    const around = Math.atan2(offset.x, offset.z) + turnDeg * DEG;
    const down = clamp(Math.acos(offset.y / offset.length()) + tiltDeg * DEG, 0.01, maxPolarAngle);
    this.#camera.position.set(Math.sin(down) * Math.sin(around), Math.cos(down), Math.sin(down) * Math.cos(around)).multiplyScalar(distance).add(target);
    this.#controls.update();
    this.#cameraMoved();
  }

  /** What is under a point of the screen, and where that is on the ground of the map. */
  pick(clientX: number, clientY: number): { thing: ThingRef | null; ground: Pt | null } {
    const box = this.canvas.getBoundingClientRect();
    this.#raycaster.setFromCamera(new Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), this.#camera);
    const hit = this.#raycaster.intersectObject(this.#solids.group).find((h) => !(h.object.type === 'LineSegments'));
    let o = hit?.object ?? null;
    while (o && !o.userData.id) o = o.parent;
    const point = this.#raycaster.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3());
    const model = this.#model;
    return { thing: o ? (o.userData as ThingRef) : null, ground: point && model ? [point.x + model.widthFt / 2, point.z + model.depthFt / 2] : null };
  }

  /** While something is being dragged, the camera stays put. */
  holdCamera(hold: boolean): void {
    this.#controls.enabled = !hold;
  }

  dispose(): void {
    cancelAnimationFrame(this.#frame);
    this.canvas.removeEventListener('webglcontextlost', this.#lost);
    this.#controls.dispose();
    for (const { group, res } of [this.#solids, this.#ground, this.#shade, this.#sun, this.#mark]) res.clear(group);
    this.#light.dispose();
    this.#ambient.dispose();
    this.#renderer.dispose();
    this.#renderer.forceContextLoss();
    this.canvas.remove();
  }

  #texture(res: Resources, picture: HTMLCanvasElement) {
    const texture = res.keep(new CanvasTexture(picture));
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = this.#renderer.capabilities.getMaxAnisotropy();
    return texture;
  }

  #lotGeometry(res: Resources): BufferGeometry {
    const model = this.#model!;
    const geometry = res.keep(new ShapeGeometry(groundShape(model.lot, model)));
    this.#mapToLot(geometry, (v) => v.set(v.x, 0, -v.y), model);
    return geometry;
  }

  /** Texture coordinates by place on the lot. */
  #mapToLot(geometry: BufferGeometry, toScene: (v: Vector3) => Vector3, model: SceneModel): void {
    const at = geometry.attributes.position as BufferAttribute;
    const uv = geometry.attributes.uv as BufferAttribute;
    const v = new Vector3();
    for (let i = 0; i < at.count; i++) {
      toScene(v.fromBufferAttribute(at, i));
      uv.setXY(i, v.x / model.widthFt + 0.5, 0.5 - v.z / model.depthFt);
    }
  }

  #place({ position, target }: CameraPose): void {
    this.#camera.position.set(...position);
    this.#controls.target.set(...target);
    this.#controls.update();
    this.#cameraMoved();
  }

  /** Someone took hold of the camera: a flight under way ends there. */
  #takeOver = () => {
    this.#flight = null;
    this.#events.onTaken();
  };

  #cameraMoved = () => {
    this.#events.onCamera(this.pose());
    this.#invalidate();
  };

  #lost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.#frame);
    this.#events.onLost();
  };

  #invalidate = () => {
    this.#frame ||= requestAnimationFrame(this.#draw);
  };

  /** Beds that stand behind each other would have their names on top of each other: move those apart. */
  #spreadTags(): void {
    this.#camera.updateMatrixWorld();
    const { width, height } = this.#renderer.getSize(new Vector2());
    const perUnit = (this.#camera.projectionMatrix.elements[5] * height) / 2;
    const requests = this.#tags.flatMap((tag) => {
      const at = tag.position.clone().project(this.#camera);
      if (at.z > 1) return []; // behind the camera
      const [x, y, w, h] = [((at.x + 1) * width) / 2, ((1 - at.y) * height) / 2, tag.scale.x * perUnit, tag.scale.y * perUnit];
      return [{ item: { tag, x, y, w, h }, w, h, spots: [[x, y - h / 2]] as Pt[], priority: 0, required: true }];
    });
    for (const { item: { tag, x, y, w, h }, x: toX, y: toY } of placeLabels(requests, { x0: 0, y0: 0, x1: width, y1: height }, 2)) {
      tag.center.set(0.5 - (toX - x) / w, 0.5 - (y - toY) / h);
    }
  }

  #draw = (now: number) => {
    this.#frame = 0;
    if (this.#flight) {
      const { from, to, start } = this.#flight;
      const t = clamp((now - start) / MOVE_MS, 0, 1);
      const eased = t * t * (3 - 2 * t);
      const between = (a: Vec3, b: Vec3) => a.map((v, i) => v + (b[i] - v) * eased) as Vec3;
      if (t === 1) this.#flight = null;
      this.#place({ position: between(from.position, to.position), target: between(from.target, to.target) });
    }
    this.#spreadTags();
    // Looking from where the sun is, it would stand between you and the yard.
    if (this.#ball) this.#ball.visible = this.#camera.position.angleTo(this.#ball.position) > 12 * DEG;
    this.#renderer.render(this.#scene, this.#camera);
    this.canvas.dataset.frames = String(Number(this.canvas.dataset.frames) + 1);
  };
}
