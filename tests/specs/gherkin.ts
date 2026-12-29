// Reads .feature files: Feature, Rule, Background, Scenario, Scenario Outline with its Examples, and tags.
// Anything else is a mistake in the file, and says so.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SPECS = 'specs';

export interface Step {
  text: string;
  line: number;
}
export interface Scenario {
  feature: string;
  file: string;
  line: number;
  name: string;
  tags: string[];
  /** The background's steps, then its own, with the example's values filled in. */
  steps: Step[];
}

const cells = (row: string) => row.split('|').slice(1, -1).map((c) => c.trim());

export function parseFeature(file: string, text: string): Scenario[] {
  const out: Scenario[] = [];
  const background: Step[] = [];
  let feature = '';
  let tags: string[] = [];
  let into: Step[] | null = null;
  let outline: { name: string; tags: string[]; line: number; steps: Step[]; header: string[] | null } | null = null;
  let inExamples = false;

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const s = raw.trim();
    const fail = (why: string): never => {
      throw new Error(`${file}:${line}: ${why}: “${s}”`);
    };
    if (!s || s.startsWith('#')) return;
    if (s.startsWith('@')) {
      tags.push(...s.split(/\s+/));
      return;
    }
    const heading = /^(Feature|Rule|Background|Scenario Outline|Scenario|Examples):\s*(.*)$/.exec(s);
    if (heading) {
      const [, kind, name] = heading;
      if (kind === 'Feature') feature = name;
      else if (kind === 'Background') into = background;
      else if (kind === 'Examples') {
        if (!outline) return fail('Examples without an outline');
        inExamples = true;
        outline.header = null;
        return;
      } else if (kind !== 'Rule') {
        const steps: Step[] = [];
        into = steps;
        outline = kind === 'Scenario Outline' ? { name, tags, line, steps, header: null } : null;
        if (!outline) out.push({ feature, file, line, name, tags, steps });
        tags = [];
      }
      inExamples = false;
      return;
    }
    if (s.startsWith('|')) {
      if (!inExamples || !outline) return fail('A table outside Examples');
      if (!outline.header) {
        outline.header = cells(s);
        return;
      }
      const values = Object.fromEntries(outline.header.map((h, k) => [h, cells(s)[k]]));
      const fill = (t: string) => t.replace(/<([^>]+)>/g, (m, k: string) => values[k] ?? m);
      out.push({ feature, file, line, name: `${outline.name} (${Object.values(values).join(', ')})`, tags: outline.tags, steps: outline.steps.map((x) => ({ ...x, text: fill(x.text) })) });
      return;
    }
    const step = /^(Given|When|Then|And|But)\s+(.+)$/.exec(s);
    if (step) {
      if (!into) return fail('A step outside a scenario');
      into.push({ text: step[2], line });
      return;
    }
    // The story under "Feature:" is for people.
    if (into || inExamples) fail('Not a step');
  });
  return out.map((s) => ({ ...s, steps: [...background, ...s.steps] }));
}

export const featureFiles = () => readdirSync(SPECS).filter((f) => f.endsWith('.feature')).sort();
export const scenarios = (): Scenario[] => featureFiles().flatMap((f) => parseFeature(f, readFileSync(join(SPECS, f), 'utf8')));
