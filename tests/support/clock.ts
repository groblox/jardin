// A clock that only moves when told to. `advance` runs whatever falls due on the way, in order, and waits for it.
import type { Clock } from '../../server/clock.ts';

export function fakeClock(start: string | number = Date.now()) {
  let now = new Date(start).getTime();
  let jobs: { at: number; every?: number; fn: () => Promise<unknown> }[] = [];
  const add = (job: (typeof jobs)[number]) => {
    jobs.push(job);
    return () => void (jobs = jobs.filter((j) => j !== job));
  };
  const clock: Clock = {
    now: () => now,
    after: (ms, fn) => add({ at: now + ms, fn }),
    every: (ms, fn) => add({ at: now + ms, every: ms, fn }),
  };
  return {
    ...clock,
    set(to: string | number) {
      now = new Date(to).getTime();
    },
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = jobs.filter((j) => j.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        now = Math.max(now, due.at);
        if (due.every) due.at += due.every;
        else jobs = jobs.filter((j) => j !== due);
        await due.fn().catch(() => {});
      }
      now = end;
    },
  };
}
