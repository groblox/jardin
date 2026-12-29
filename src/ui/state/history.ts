// Undo and redo: snapshots of the garden. Edits that follow each other quickly (a drag, typing) are one step.
import type { Garden } from '../../core/model/types.ts';

const STEP_MS = 700;
const KEEP = 80;

export class EditHistory {
  #past: Garden[] = [];
  #future: Garden[] = [];
  #lastEdit = -Infinity;
  /** Changes with every edit, undo and redo. */
  revision = 0;

  get canUndo() {
    return this.#past.length > 0;
  }
  get canRedo() {
    return this.#future.length > 0;
  }

  /** Remember `before`, unless this edit belongs to the step before it. */
  record(before: Garden, now = Date.now()): void {
    this.revision++;
    if (now - this.#lastEdit > STEP_MS) {
      this.#past = [...this.#past.slice(1 - KEEP), before];
      this.#future = [];
    }
    this.#lastEdit = now;
  }

  /** The next edit starts a step of its own. */
  endStep(): void {
    this.#lastEdit = -Infinity;
  }

  undo(current: Garden): Garden | undefined {
    return this.#move(this.#past, this.#future, current);
  }

  redo(current: Garden): Garden | undefined {
    return this.#move(this.#future, this.#past, current);
  }

  clear(): void {
    this.#past = [];
    this.#future = [];
    this.endStep();
  }

  #move(from: Garden[], to: Garden[], current: Garden): Garden | undefined {
    const next = from.pop();
    if (!next) return undefined;
    to.push(current);
    this.revision++;
    this.endStep();
    return next;
  }
}
