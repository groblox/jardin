// Speed, privacy, and how the code hangs together.
import { expect } from 'vitest';
import { instantShade } from '../../../src/core/sun/sunmap.ts';
import { sample, TODAY } from '../../support/gardens.ts';
import { allNumbers } from '../../support/numbers.ts';
import { privateThings, publishedFiles, sources, wrongWay } from '../../support/repository.ts';
import type { Steps } from '../steps.ts';

/** Long because they are tables of facts, not code. */
const DATA_TABLES = ['src/core/crops/plantguides.ts'];

export const qualitySteps = (steps: Steps) => steps
  .on('the shade is drawn for {number} different hours', (w, hours) => {
    const began = performance.now();
    for (let h = 0; h < hours; h++) instantShade(w.garden.site, new Date(Date.parse(`${TODAY}T10:00:00Z`) + h * 3600000 / 2), 1);
    w.each = (performance.now() - began) / hours;
  })
  .on('each drawing takes less than {number} milliseconds on average', ({ each }, most) => expect(each).toBeLessThan(most))
  .on('it takes less than {number} seconds', ({ took }, most) => expect(took).toBeLessThan(most * 1000))

  .on('every file that would be published is searched', (w) => {
    const files = publishedFiles();
    expect(files).toEqual(expect.arrayContaining(['README.md', 'package.json', 'src/core/model/types.ts']));
    w.found = privateThings(files);
  })
  .on('there is no personal path, private address, e-mail address or key', ({ found }) => expect(found).toEqual([]))

  .on('the sample yard on a fixed day', (w) => {
    w.garden = sample();
    w.before = structuredClone(w.garden);
  })
  .on('the jobs, the water and the shade are worked out twice', (w) => void (w.answers = [allNumbers(w.garden), allNumbers(w.garden)]))
  .on('both answers are the same', ({ answers: [a, b] }) => {
    expect(a.today.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
  })
  .on('the garden itself was not changed', ({ garden, before }) => expect(garden).toEqual(before))

  .on('the source code is read', (w) => void (w.sources = sources()))
  .on('the core uses no browser and no Node features', ({ sources: all }) => {
    const core = all.filter((s: { file: string }) => s.file.startsWith('src/core/'));
    expect(core.length).toBeGreaterThan(40);
    for (const { file, text, imports } of core) {
      expect(imports.filter((i: string) => i.startsWith('node:')), file).toEqual([]);
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').replace(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""');
      expect(code.match(/\b(document|window|localStorage|navigator|process|Buffer|__dirname)\b\s*[.[(]/g), file).toBeNull();
    }
  })
  .on('the layers only depend inwards', ({ sources: all }) => expect(wrongWay(all)).toEqual([]))
  .on('no source file is longer than {number} lines, tables of data aside', ({ sources: all }, most) => {
    expect(all.filter((s: { file: string; lines: number }) => s.lines > most && !DATA_TABLES.includes(s.file)).map((s: { file: string; lines: number }) => `${s.file} ${s.lines}`)).toEqual([]);
  });
