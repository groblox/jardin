// The scene's solids as meshes. Map feet become scene feet: x right, z down the map, y up, from the middle
// of the lot.
import {
  BoxGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, DoubleSide, EdgesGeometry, ExtrudeGeometry, FrontSide, Group, IcosahedronGeometry, LineBasicMaterial,
  LineSegments, Mesh, MeshLambertMaterial, NearestFilter, PlaneGeometry, RingGeometry, Shape, Sprite, SpriteMaterial, SRGBColorSpace, TextureLoader, type Object3D, type Texture,
} from 'three';
import type { BuildingObstacle, FenceObstacle, Pt } from '../../core/model/types.ts';
import type { SceneBed, SceneCrop, SceneModel, SceneTree } from '../../core/scene/scene.ts';
import { DEG } from '../../core/shared/util.ts';
import { plantSprite } from '../components/PlantIcon.tsx';
import type { Resources } from './resources.ts';

const COLOR = { wall: '#d9d3c4', roof: '#8b8478', edge: '#6d675c', bark: '#6b4b2a', leaf: '#5f8f4e', needle: '#35604a', bare: '#8a7a66', fence: '#a07c50', timber: '#a9814f', soil: '#4f3826', mulch: '#7a5b3a', stem: '#5c8a45', selected: '#16a7d8' };
const FENCE_THICK = 0.35;

/** A shape on the ground from map corners; laid flat, its y axis runs down the map. */
export function groundShape(points: Pt[], model: SceneModel): Shape {
  const shape = new Shape();
  points.forEach(([x, y], i) => shape[i ? 'lineTo' : 'moveTo'](x - model.widthFt / 2, -(y - model.depthFt / 2)));
  shape.closePath();
  return shape;
}

export class SolidBuilder {
  #res: Resources;
  #model: SceneModel;
  #textures: Map<string, Texture>;
  #changed: () => void;

  /** `changed` is called when a crop's picture arrives. */
  constructor(res: Resources, model: SceneModel, changed: () => void) {
    this.#res = res;
    this.#model = model;
    this.#textures = new Map();
    this.#changed = changed;
  }

  /** One object per thing on the site, tagged with what it is. */
  build(): Object3D[] {
    const { buildings, trees, fences, beds, crops } = this.#model;
    const tag = (type: 'bed' | 'obstacle', id: string, o: Object3D) => {
      o.userData = { type, id };
      return o;
    };
    return [
      ...buildings.map((b) => tag('obstacle', b.id, this.#building(b))),
      ...trees.map((t) => tag('obstacle', t.id, this.#tree(t))),
      ...fences.map((f) => tag('obstacle', f.id, this.#fence(f))),
      ...beds.map((b) => tag('bed', b.id, this.#bed(b, crops.filter((c) => c.bedId === b.id)))),
    ];
  }

  /** A glowing line round the selected thing. */
  highlight(id: string): Object3D | null {
    const m = this.#model;
    const line = this.#res.keep(new LineBasicMaterial({ color: COLOR.selected, depthTest: false }));
    const tree = m.trees.find((t) => t.id === id);
    if (tree) {
      const r = tree.canopyRadiusFt;
      const ring = this.#mesh(new RingGeometry(r, r + 0.6, 48), COLOR.selected);
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(this.#at(tree.x, tree.y, 0.15));
      return ring;
    }
    const outline = (geometry: BoxGeometry | ExtrudeGeometry) => {
      const edges = this.#res.keep(new EdgesGeometry(this.#res.keep(geometry)));
      const lines = new LineSegments(edges, line);
      lines.renderOrder = 2;
      return lines;
    };
    const building = m.buildings.find((b) => b.id === id);
    if (building) return this.#upright(outline(this.#block(building)));
    const fence = m.fences.find((f) => f.id === id);
    if (fence) return this.#alongFence(fence, outline(new BoxGeometry(this.#fenceLength(fence), fence.heightFt, FENCE_THICK + 0.3)));
    const bed = m.beds.find((b) => b.id === id);
    if (!bed) return null;
    const box = outline(new BoxGeometry(bed.widthFt + 0.3, bed.heightFt + 0.2, bed.lengthFt + 0.3));
    box.position.copy(this.#at(bed.x, bed.y, bed.heightFt / 2));
    box.rotation.y = -bed.rotDeg * DEG;
    return box;
  }

  #at(x: number, y: number, z = 0) {
    return { x: x - this.#model.widthFt / 2, y: z, z: y - this.#model.depthFt / 2 };
  }

  #mesh(geometry: ConstructorParameters<typeof Mesh>[0] & Parameters<Resources['keep']>[0], color: string, opacity = 1): Mesh {
    const material = new MeshLambertMaterial({ color, transparent: opacity < 1, opacity, side: opacity < 1 ? DoubleSide : FrontSide, flatShading: true });
    return new Mesh(this.#res.keep(geometry) as Mesh['geometry'], this.#res.keep(material));
  }

  #block = (b: BuildingObstacle) => new ExtrudeGeometry(groundShape(b.points, this.#model), { depth: b.heightFt, bevelEnabled: false });

  /** An extruded footprint, stood up. */
  #upright<T extends Object3D>(o: T): T {
    o.rotation.x = -Math.PI / 2;
    return o;
  }

  #building(b: BuildingObstacle): Object3D {
    const geometry = this.#res.keep(this.#block(b));
    const roof = this.#res.keep(new MeshLambertMaterial({ color: COLOR.roof }));
    const wall = this.#res.keep(new MeshLambertMaterial({ color: COLOR.wall }));
    const edges = this.#res.keep(new EdgesGeometry(geometry));
    const group = new Group().add(new Mesh(geometry, [roof, wall]), new LineSegments(edges, this.#res.keep(new LineBasicMaterial({ color: COLOR.edge }))));
    return this.#upright(group);
  }

  #tree(t: SceneTree): Object3D {
    const group = new Group();
    const crown = Math.max(1, t.heightFt - t.trunkHeightFt);
    const trunk = this.#mesh(new CylinderGeometry(0.3, 0.3 + t.heightFt * 0.012, t.trunkHeightFt + crown * 0.4, 8), COLOR.bark);
    trunk.position.y = (t.trunkHeightFt + crown * 0.4) / 2;
    group.add(trunk);
    if (t.deciduous) {
      const canopy = this.#mesh(new IcosahedronGeometry(1, 2), t.leafy ? COLOR.leaf : COLOR.bare, t.leafy ? 0.92 : 0.28);
      canopy.scale.set(t.canopyRadiusFt, crown / 2, t.canopyRadiusFt);
      canopy.position.y = t.trunkHeightFt + crown / 2;
      group.add(canopy);
    } else {
      const cone = this.#mesh(new ConeGeometry(t.canopyRadiusFt, crown, 12), COLOR.needle);
      cone.position.y = t.trunkHeightFt + crown / 2;
      group.add(cone);
    }
    group.position.copy(this.#at(t.x, t.y));
    return group;
  }

  #fenceLength = (f: FenceObstacle) => Math.max(0.1, Math.hypot(f.x2 - f.x1, f.y2 - f.y1));

  #alongFence<T extends Object3D>(f: FenceObstacle, o: T): T {
    o.position.copy(this.#at((f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2, f.heightFt / 2));
    o.rotation.y = -Math.atan2(f.y2 - f.y1, f.x2 - f.x1);
    return o;
  }

  #fence(f: FenceObstacle): Object3D {
    return this.#alongFence(f, this.#mesh(new BoxGeometry(this.#fenceLength(f), f.heightFt, FENCE_THICK), COLOR.fence, 1 - f.transmittance * 0.75));
  }

  #bed(b: SceneBed, crops: SceneCrop[]): Object3D {
    const group = new Group();
    const frame = this.#mesh(new BoxGeometry(b.widthFt, Math.max(0.1, b.heightFt), b.lengthFt), COLOR.timber);
    frame.position.y = b.heightFt / 2;
    const soil = this.#mesh(new PlaneGeometry(Math.max(0.2, b.widthFt - 0.3), Math.max(0.2, b.lengthFt - 0.3)), b.mulched ? COLOR.mulch : COLOR.soil);
    soil.rotation.x = -Math.PI / 2;
    soil.position.y = b.heightFt + 0.03;
    group.add(frame, soil);
    group.position.copy(this.#at(b.x, b.y));
    group.rotation.y = -b.rotDeg * DEG;
    // Crops know their place on the map, so they stand outside the turned group.
    return crops.length ? new Group().add(group, ...crops.map((c) => this.#crop(c))) : group;
  }

  /** The crop's picture, always facing the camera, on a stem when the plant is taller than its picture. */
  #crop(c: SceneCrop): Object3D {
    const group = new Group();
    const size = Math.max(0.5, c.spreadFt);
    const texture = this.#picture(c.plantId);
    if (texture) {
      const sprite = new Sprite(this.#res.keep(new SpriteMaterial({ map: texture, alphaTest: 0.4 })));
      sprite.scale.set(size, size, 1);
      sprite.center.set(0.5, 0);
      sprite.position.y = Math.max(0, c.heightFt - size);
      group.add(sprite);
    }
    if (c.heightFt > size || !texture) {
      const stem = this.#mesh(new CylinderGeometry(0.05, 0.08, c.heightFt, 5), COLOR.stem);
      stem.position.y = c.heightFt / 2;
      group.add(stem);
    }
    group.position.copy(this.#at(c.x, c.y, c.z));
    return group;
  }

  #picture(plantId: string): Texture | null {
    const url = plantSprite(plantId);
    if (!url) return null;
    const known = this.#textures.get(plantId);
    if (known) return known;
    const texture = this.#res.keep(new TextureLoader().load(url, this.#changed));
    texture.colorSpace = SRGBColorSpace;
    texture.magFilter = NearestFilter;
    this.#textures.set(plantId, texture);
    return texture;
  }
}

/** A name that keeps its size on screen and shows through whatever stands before it. */
export function nameTag(res: Resources, text: string): Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = '600 28px system-ui, sans-serif';
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 28;
  canvas.height = 44;
  ctx.font = font;
  ctx.fillStyle = 'rgba(20, 24, 18, 0.72)';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 14, 23);
  const texture = res.keep(new CanvasTexture(canvas));
  texture.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(res.keep(new SpriteMaterial({ map: texture, depthTest: false, sizeAttenuation: false })));
  const height = 0.032;
  sprite.scale.set((height * canvas.width) / canvas.height, height, 1);
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 3;
  return sprite;
}
