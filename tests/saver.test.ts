// The page's side of saving: nothing lost while the server is away, nothing overwritten without asking.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Garden } from '../src/core/model/types.ts';
import { Saver, type Conflict, type SaveState } from '../src/ui/state/saver.ts';
import { sample } from './support/gardens.ts';

const named = (name: string): Garden => ({ ...sample(), site: { ...sample().site, name } });
const conflict = Object.assign(new Error('Changed elsewhere'), { status: 409, data: { conflict: true, updatedAt: 'v9' } });

function setup() {
  const s = {
    garden: named('stored'),
    /** What each request brings back; "ok" when there is nothing left in the list. */
    answers: [] as (Error | Promise<void>)[],
    sent: [] as { name: string; base: string | null; overwrite?: boolean }[],
    states: [] as SaveState[],
    conflict: null as Conflict | null,
    tookTheirs: 0,
  };
  const saver = new Saver({
    current: () => s.garden,
    async send(garden, { base, overwrite }) {
      s.sent.push({ name: garden.site.name!, base, overwrite });
      const n = s.sent.length;
      const answer = s.answers.shift();
      if (answer instanceof Error) throw answer;
      await answer;
      return { updatedAt: `v${n + 1}` };
    },
    async takeTheirs() {
      s.tookTheirs++;
      s.garden = named('theirs');
      saver.loaded(s.garden, 'v9');
    },
    onState: (state) => void s.states.push(state),
    onConflict: (c) => void (s.conflict = c),
  });
  saver.loaded(s.garden, 'v1');
  const edit = (name: string, byUser = true) => {
    s.garden = named(name);
    saver.edited(byUser);
  };
  return { s, saver, edit, names: () => s.sent.map((x) => x.name) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('saving from the page', () => {
  it('waits for a pause, then sends the latest garden with the version it builds on', async () => {
    const { s, saver, edit } = setup();
    edit('a');
    await vi.advanceTimersByTimeAsync(500);
    edit('b');
    await vi.advanceTimersByTimeAsync(500);
    expect(s.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(300);
    expect(s.sent).toEqual([{ name: 'b', base: 'v1', overwrite: undefined }]);
    expect([saver.base, saver.dirty, s.states.at(-1)]).toEqual(['v2', false, 'saved']);
  });

  it('sends one at a time: what was edited meanwhile goes next, on the new version', async () => {
    const { s, edit } = setup();
    let arrive!: () => void;
    s.answers.push(new Promise((ok) => (arrive = ok)));
    edit('a');
    await vi.advanceTimersByTimeAsync(800);
    edit('b');
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.sent).toHaveLength(1);
    arrive();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.sent.map(({ name, base }) => [name, base])).toEqual([['a', 'v1'], ['b', 'v2']]);
  });

  it('keeps trying while the server is away, at growing intervals', async () => {
    const { s, edit, names } = setup();
    s.answers.push(new Error('away'), new Error('away'));
    edit('a');
    await vi.advanceTimersByTimeAsync(700);
    expect(s.states.at(-1)).toBe('error');
    await vi.advanceTimersByTimeAsync(4000);
    expect(names()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(names()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(names()).toEqual(['a', 'a', 'a']);
    expect(s.states.at(-1)).toBe('saved');
  });

  it('stops at another device’s save, and keeps mine only when told to', async () => {
    const { s, saver, edit, names } = setup();
    s.answers.push(conflict);
    edit('mine');
    await vi.advanceTimersByTimeAsync(700);
    expect(s.conflict).toEqual({ updatedAt: 'v9' });
    edit('mine, later');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(names()).toEqual(['mine']);
    await saver.keepMine();
    expect(s.sent.at(-1)).toEqual({ name: 'mine, later', base: 'v9', overwrite: true });
    expect([s.conflict, s.states.at(-1)]).toEqual([null, 'saved']);
  });

  it('takes theirs when asked, and by itself when only bookkeeping would be lost', async () => {
    const asked = setup();
    asked.s.answers.push(conflict);
    asked.edit('mine');
    await vi.advanceTimersByTimeAsync(700);
    await asked.saver.keepTheirs();
    expect([asked.s.garden.site.name, asked.s.conflict, asked.saver.dirty]).toEqual(['theirs', null, false]);

    const quiet = setup();
    quiet.s.answers.push(conflict);
    quiet.edit('sun worked out', false);
    await vi.advanceTimersByTimeAsync(700);
    expect([quiet.s.tookTheirs, quiet.s.conflict]).toEqual([1, null]);
  });
});
