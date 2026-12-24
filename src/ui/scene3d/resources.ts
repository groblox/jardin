// Everything given to the graphics card is noted here when it is made, so it can all be given back.
import type { BufferGeometry, Material, Object3D, Texture } from 'three';

type Disposable = BufferGeometry | Material | Texture;

export class Resources {
  #kept = new Set<Disposable>();

  keep<T extends Disposable>(thing: T): T {
    this.#kept.add(thing);
    return thing;
  }

  /** Take the objects out of their parent and free everything noted. */
  clear(parent?: Object3D): void {
    parent?.clear();
    for (const thing of this.#kept) thing.dispose();
    this.#kept.clear();
  }
}
