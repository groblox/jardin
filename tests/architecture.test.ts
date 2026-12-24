// docs/architecture.md, held to. The specs check the direction of the imports and the size of the files
// (specs/non-functional.feature); this checks the rest of what the document promises.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CORE_ORDER, publishedFiles, sources } from './support/repository.ts';

const all = sources();
const packages = (under: string) => new Set(all.filter((s) => s.file.startsWith(under)).flatMap((s) => s.imports).filter((i) => !/^(src|server|scripts)\/|^node:|\.css$/.test(i)).map((i) => i.split('/')[0]));

/** Exported for the tests alone: the way back, to check the way there. */
const WAY_BACK = ['fToC', 'pixelToAzEl', 'asOpenMeteo'];

describe('the architecture', () => {
  it('has the folders of the core that the document lists, in that order', () => {
    const doc = readFileSync('docs/architecture.md', 'utf8');
    const table = doc.slice(doc.indexOf('## Core'), doc.indexOf('### The garden file'));
    expect([...table.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1])).toEqual(CORE_ORDER);
    expect(new Set(all.filter((s) => s.file.startsWith('src/core/')).map((s) => s.file.split('/')[2]))).toEqual(new Set(CORE_ORDER));
  });

  it('keeps to its few dependencies', () => {
    expect(packages('src/core/')).toEqual(new Set());
    expect(packages('server/')).toEqual(new Set(['laz-perf']));
    expect([...packages('src/ui/')].sort()).toEqual(['react', 'react-dom', 'three']);
  });

  it('knows Three.js only in the 3D view, which is fetched when it is opened', () => {
    expect(all.filter((s) => s.imports.includes('three') && !s.file.startsWith('src/ui/scene3d/')).map((s) => s.file)).toEqual([]);
    const outside = all.filter((s) => s.file.startsWith('src/ui/') && !s.file.startsWith('src/ui/scene3d/'));
    expect(outside.flatMap((s) => [...s.text.matchAll(/^import .*scene3d\/.*/gm)].map((m) => `${s.file}: ${m[0]}`)).filter((l) => !l.includes('import type'))).toEqual([]);
  });

  it('has no exported value that nothing uses', () => {
    const texts = publishedFiles().filter((f) => /^(src|server|scripts)\/.*\.tsx?$|^vite/.test(f)).map((f) => ({ f, text: readFileSync(f, 'utf8') }));
    const unused = all.flatMap(({ file, text }) => [...text.matchAll(/^export (?:async )?(?:const|let|function\*?|class) (\w+)/gm)].flatMap(([, name]) => {
      const word = new RegExp(`\\b${name}\\b`, 'g');
      const used = text.match(word)!.length > 1 || texts.some((t) => t.f !== file && t.text.match(word));
      return used || WAY_BACK.includes(name) ? [] : [`${file} ${name}`];
    }));
    expect(unused).toEqual([]);
  });
});
