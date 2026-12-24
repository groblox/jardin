// Ties the sentences of the specs to code, and runs them as tests.
import { describe, it } from 'vitest';
import { scenarios, type Scenario } from './gherkin.ts';

/** What the steps of one scenario tell each other. */
export type World = Record<string, any> & { cleanup: (() => unknown)[] };
type StepFn = (w: World, ...args: any[]) => unknown;

/** `{string}` is a quoted text, `{number}` a number, `{word}` anything up to the next space. */
const HOLES: Record<string, [string, (s: string) => unknown]> = {
  string: ['"([^"]*)"', (s) => s],
  number: ['(-?\\d+(?:\\.\\d+)?)', Number],
  word: ['(\\S+)', (s) => s],
  text: ['(.+)', (s) => s],
};

export class Steps {
  #used = new Set<string>();
  #steps: { re: RegExp; read: ((s: string) => unknown)[]; fn: StepFn; text: string }[] = [];

  /** Say what a sentence means. The same sentence may start with Given, When or Then. */
  on(text: string, fn: StepFn): this {
    const read: ((s: string) => unknown)[] = [];
    const re = text.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (_, kind: string) => {
      const [pattern, parse] = HOLES[kind];
      read.push(parse);
      return pattern;
    });
    this.#steps.push({ re: new RegExp(`^${re}$`), read, fn, text });
    return this;
  }

  find(text: string): (w: World) => unknown {
    const hits = this.#steps.flatMap((s) => {
      const m = s.re.exec(text);
      return m ? [{ ...s, args: m.slice(1).map((v, i) => s.read[i](v)) }] : [];
    });
    if (hits.length !== 1) throw new Error(hits.length ? `More than one meaning for “${text}”: ${hits.map((h) => h.text).join(' / ')}` : `No step for “${text}”`);
    const [{ fn, args, text: sentence }] = hits;
    this.#used.add(sentence);
    return (w) => fn(w, ...args);
  }

  /** Sentences that no scenario looked up. */
  unused(): string[] {
    return this.#steps.map((s) => s.text).filter((s) => !this.#used.has(s));
  }
}

/** Room for a slow computer; a scenario takes a fraction of a second. */
const TIMEOUT = 30_000;

async function run(steps: Steps, s: Scenario): Promise<void> {
  // Every sentence is looked up first, so a missing one fails before anything has happened.
  const plan = s.steps.map((step) => ({ ...step, run: steps.find(step.text) }));
  const world: World = { cleanup: [] };
  try {
    for (const step of plan) {
      try {
        await step.run(world);
      } catch (e) {
        if (e instanceof Error) e.message = `${s.file}:${step.line} “${step.text}”\n${e.message}`;
        throw e;
      }
    }
  } finally {
    for (const undo of world.cleanup.reverse()) await undo();
  }
}

/** A test for every scenario with this tag, grouped by feature. */
export function runScenarios(tag: '@domain' | '@api' | '@browser', steps: Steps, { concurrent = false } = {}): void {
  const byFeature = Map.groupBy(scenarios().filter((s) => s.tags.includes(tag)), (s) => s.feature);
  for (const [feature, list] of byFeature) {
    describe(feature, () => {
      for (const s of list) (concurrent ? it.concurrent : it)(s.name, () => run(steps, s), TIMEOUT);
    });
  }
}
