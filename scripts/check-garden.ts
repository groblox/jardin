// Says whether this version of Jardin can open a garden file, and what it finds in it. It only reads.
//
//   node scripts/check-garden.ts path/to/garden.json
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PLANT_BY_ID } from '../src/core/crops/plants.ts';
import { gardenProblem } from '../src/core/gardenfile/problems.ts';
import { repairGarden } from '../src/core/gardenfile/repair.ts';
import type { Garden } from '../src/core/model/types.ts';

const count = (g: Partial<Garden>) => ({
  beds: g.beds?.length ?? 0,
  plantings: g.beds?.reduce((n, b) => n + (b.plantings?.length ?? 0), 0) ?? 0,
  'things on the site': g.site?.obstacles?.length ?? 0,
  'journal entries': g.journal?.length ?? 0,
  'of which harvests': g.journal?.filter((e) => e.kind === 'harvest').length ?? 0,
  'seed packets': g.seeds?.length ?? 0,
  'marks on jobs': Object.keys(g.agendaMarks ?? {}).length,
});

export function checkGarden(text: string): { ok: boolean; lines: string[] } {
  const raw = JSON.parse(text);
  const opened = repairGarden(raw);
  if (!opened) return { ok: false, lines: [`This is not a garden file: ${gardenProblem(raw)}`] };
  const [before, after] = [count(raw), count(opened.garden)];
  const kinds = Object.keys(before) as (keyof typeof before)[];
  const lost = kinds.filter((k) => after[k] < before[k]);
  const unknown = [...new Set(opened.garden.beds.flatMap((b) => b.plantings.map((p) => p.plantId)))].filter((id) => !PLANT_BY_ID[id]);
  return {
    ok: !lost.length && !opened.notes.length,
    lines: [
      ...kinds.map((k) => `${String(after[k]).padStart(5)} ${k}${after[k] < before[k] ? ` (the file has ${before[k]})` : ''}`),
      ...opened.notes,
      ...(unknown.length ? [`Kept, but unknown to this version: ${unknown.join(', ')}`] : []),
      lost.length || opened.notes.length ? 'It opens, with the repairs above.' : 'It opens, with everything in it.',
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error('Which file? node scripts/check-garden.ts path/to/garden.json');
  const { ok, lines } = checkGarden(readFileSync(process.argv[2], 'utf8'));
  console.log(lines.join('\n'));
  process.exitCode = ok ? 0 : 1;
}
