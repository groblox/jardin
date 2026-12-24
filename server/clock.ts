// Time, as the server's own schedules see it. The tests bring a clock they can wind forward, so "ten
// minutes pass" takes no time.
export interface Clock {
  now(): number;
  /** Run `fn` after `ms`, or again and again. The returned function cancels it. */
  after(ms: number, fn: () => Promise<unknown>): () => void;
  every(ms: number, fn: () => Promise<unknown>): () => void;
}

const quietly = (fn: () => Promise<unknown>) => () => void fn().catch((e) => console.error(e?.message ?? e));

export const systemClock: Clock = {
  now: () => Date.now(),
  after: (ms, fn) => {
    const t = setTimeout(quietly(fn), ms);
    return () => clearTimeout(t);
  },
  every: (ms, fn) => {
    const t = setInterval(quietly(fn), ms);
    return () => clearInterval(t);
  },
};
