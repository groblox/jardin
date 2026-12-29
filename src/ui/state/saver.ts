// Saving, one request at a time. Each carries the latest garden and the version it builds on, so a slow
// upload can't land after a newer one and another device's save is never overwritten without asking.
// It retries with growing pauses while the server is away, and stops at a conflict.
import type { Garden } from '../../core/model/types.ts';
import type { ApiError } from '../api.ts';

export type SaveState = 'saved' | 'saving' | 'error' | 'conflict';

/** Another device saved since this one loaded. */
export interface Conflict {
  updatedAt: string;
}

export interface SaverDeps {
  current: () => Garden;
  send: (garden: Garden, opts: { base: string | null; keepalive?: boolean; overwrite?: boolean }) => Promise<{ updatedAt?: string }>;
  /** Swap in the other device's version (nothing of the user's is waiting to be saved). */
  takeTheirs: () => Promise<void>;
  onState: (state: SaveState) => void;
  onConflict: (conflict: Conflict | null) => void;
}

const WAIT_MS = 700;
const FIRST_RETRY_MS = 4000;
const LAST_RETRY_MS = 60_000;

export class Saver {
  #deps: SaverDeps;
  #saved: Garden | null = null;
  #base: string | null = null;
  #conflict: Conflict | null = null;
  /** What waits includes something the user did, not just bookkeeping (each bed's sun). */
  #byUser = false;
  #retries = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #queue: Promise<void> = Promise.resolve();

  constructor(deps: SaverDeps) {
    this.#deps = deps;
  }

  /** The version on the server that the garden here is based on. */
  get base() {
    return this.#base;
  }
  get dirty() {
    return this.#deps.current() !== this.#saved;
  }
  get paused() {
    return this.#conflict !== null;
  }

  /** `garden` is what is stored, as version `base`. */
  loaded(garden: Garden, base: string | null): void {
    clearTimeout(this.#timer);
    this.#saved = garden;
    this.#base = base;
    this.#byUser = false;
    this.#deps.onState('saved');
  }

  /** The garden changed: save it once it has been still for a moment. */
  edited(byUser: boolean): void {
    this.#byUser ||= byUser;
    if (this.paused) return;
    clearTimeout(this.#timer);
    // Undone straight back to what is stored.
    if (!this.dirty) return this.#deps.onState('saved');
    this.#deps.onState('saving');
    this.#timer = setTimeout(() => void this.save(), WAIT_MS);
  }

  save(opts: { overwrite?: boolean; keepalive?: boolean } = {}): Promise<void> {
    this.#queue = this.#queue.then(() => this.#saveNow(opts));
    return this.#queue;
  }

  /** Settle a conflict by writing this version over theirs. */
  async keepMine(): Promise<void> {
    this.#base = this.#conflict?.updatedAt ?? this.#base;
    this.#setConflict(null);
    await this.save({ overwrite: true });
  }

  async keepTheirs(): Promise<void> {
    await this.#deps.takeTheirs();
    this.#setConflict(null);
  }

  #setConflict(conflict: Conflict | null) {
    this.#conflict = conflict;
    this.#deps.onConflict(conflict);
  }

  async #saveNow({ overwrite, keepalive }: { overwrite?: boolean; keepalive?: boolean }): Promise<void> {
    const { current, send, onState, takeTheirs } = this.#deps;
    if (this.paused) return;
    clearTimeout(this.#timer);
    const garden = current();
    if (garden === this.#saved) return onState('saved');
    onState('saving');
    try {
      const { updatedAt } = await send(garden, { base: this.#base, keepalive, overwrite });
      this.#base = updatedAt ?? this.#base;
      this.#saved = garden;
      this.#retries = 0;
      // Edited while the request was on its way: the newer state goes next.
      if (this.dirty) void this.save();
      else {
        this.#byUser = false;
        onState('saved');
      }
    } catch (e) {
      const { status, data } = e as ApiError;
      if (status !== 409 || !data?.conflict) {
        onState('error');
        this.#timer = setTimeout(() => void this.save(), Math.min(LAST_RETRY_MS, FIRST_RETRY_MS * 2 ** this.#retries++));
      } else if (this.#byUser) {
        this.#setConflict({ updatedAt: data.updatedAt });
        onState('conflict');
      } else await takeTheirs().catch(() => onState('error'));
    }
  }
}
