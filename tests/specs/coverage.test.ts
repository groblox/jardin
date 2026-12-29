// The specs, their steps and the documents that describe them stay in line with each other.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apiSteps } from './api/index.ts';
import { browserSteps } from './browser/index.ts';
import { domainSteps } from './domain/index.ts';
import { featureFiles, scenarios } from './gherkin.ts';
import { Steps } from './steps.ts';

const all = scenarios();
const SUITES = {
  '@domain': domainSteps(new Steps()),
  '@api': apiSteps(new Steps()),
  '@browser': browserSteps(new Steps(), () => {
    throw new Error('Nothing is opened here');
  }),
};
const NAMES = Object.keys(SUITES);

describe('the specs', () => {
  it('say for every scenario how it runs', () => {
    expect(all.length).toBeGreaterThan(150);
    expect(all.filter((s) => s.tags.filter((t) => NAMES.includes(t)).length !== 1).map((s) => `${s.file}:${s.line} ${s.name}`)).toEqual([]);
  });

  // The browser scenarios run on their own, so without this a sentence nobody understands would go unnoticed here.
  it.each(Object.entries(SUITES))('mean something in every sentence, and leave no step unused: %s', (tag, steps) => {
    const puzzles = all.filter((s) => s.tags.includes(tag)).flatMap((s) => s.steps.flatMap((step) => {
      try {
        steps.find(step.text);
        return [];
      } catch (e) {
        return [`${s.file}:${step.line} ${(e as Error).message}`];
      }
    }));
    expect(puzzles).toEqual([]);
    expect(steps.unused()).toEqual([]);
  });
});

describe('the documents', () => {
  const architecture = readFileSync('docs/architecture.md', 'utf8');
  const matrix = architecture.slice(architecture.indexOf('## Traceability')).split('\n').filter((l) => l.startsWith('| ['));

  it('trace every feature to modules and tests that exist', () => {
    expect(matrix.map((row) => /^\| \[([\w-]+)\]/.exec(row)![1] + '.feature').sort()).toEqual(featureFiles());
    for (const row of matrix) {
      const [, , modules, tests] = row.split('|').map((cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]));
      expect(modules.length, row).toBeGreaterThan(0);
      expect(tests.length, row).toBeGreaterThan(0);
      expect([...modules, ...tests].filter((path) => !existsSync(path))).toEqual([]);
    }
  });

  it('list every feature in the table of contents', () => {
    const readme = readFileSync('specs/README.md', 'utf8');
    expect(featureFiles().filter((f) => !readme.includes(`](${f})`))).toEqual([]);
  });
});
