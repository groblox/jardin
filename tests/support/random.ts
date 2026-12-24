// Gardens with something missing or wrong in them, the same ones every time for the same seed.
import { sample } from './gardens.ts';

const JUNK: unknown[] = [undefined, null, '', 'x', -1, 0, 1e9, NaN, true, [], {}, '2027-13-45', [null]];

export function randomGarden(seed: number): unknown {
  let s = seed * 48271;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = <T>(xs: T[]): T => xs[Math.floor(random() * xs.length)];
  const root: any = JSON.parse(JSON.stringify(sample()));
  const faults = 1 + Math.floor(random() * 3);
  for (let i = 0; i < faults; i++) {
    // Walk to a random place in the file, then spoil it.
    let at: any = root;
    for (let depth = 0; depth < 6; depth++) {
      const inside = Object.keys(at).filter((k) => at[k] && typeof at[k] === 'object' && Object.keys(at[k]).length);
      if (!inside.length || random() < 0.2) break;
      at = at[pick(inside)];
    }
    const key = pick(Object.keys(at));
    if (random() < 0.4 && !Array.isArray(at)) delete at[key];
    else at[key] = structuredClone(pick(JUNK));
  }
  return JSON.parse(JSON.stringify(root));
}
