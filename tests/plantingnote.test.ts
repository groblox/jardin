// A short note on a planting: cleaning, migration of older gardens, and a round trip through the real
// server (on a throw-away DATA_DIR and port, never the live garden).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanPlantingNote, PLANTING_NOTE_MAX } from '../src/core/model/plantingnote.ts';
import { migrateGarden } from '../src/core/gardenfile/migrate.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import type { BedPlanting, Garden } from '../src/core/model/types.ts';

const withNotes = (notes: unknown[]): Garden => {
  const g = sampleGarden(new Date(2025, 0, 10));
  const pls = g.beds[0].plantings.slice(0, notes.length);
  g.beds[0].plantings = pls.map((p, i) => ({ ...p, note: notes[i] as string }));
  return g;
};
const notesOf = (g: Garden) => g.beds[0].plantings.map((p: BedPlanting) => p.note);

describe('cleanPlantingNote', () => {
  it('keeps ordinary text and trims the ends', () => {
    expect(cleanPlantingNote('  Mom’s seeds — slugs love this corner  ')).toBe('Mom’s seeds — slugs love this corner');
  });

  it('treats blank, whitespace-only and non-text as no note', () => {
    for (const v of ['', '   ', '\n\t\n', undefined, null, 7, {}, ['x']]) expect(cleanPlantingNote(v)).toBeUndefined();
  });

  it('cuts to 500 characters', () => {
    const out = cleanPlantingNote('a'.repeat(900))!;
    expect(out).toHaveLength(PLANTING_NOTE_MAX);
    expect(PLANTING_NOTE_MAX).toBe(500);
    // trailing space left by the cut is trimmed too
    expect(cleanPlantingNote('a'.repeat(499) + ' b')).toBe('a'.repeat(499));
  });

  it('keeps line breaks (at most one blank line) and drops control and invisible characters', () => {
    expect(cleanPlantingNote('one\r\ntwo\n\n\n\n\nthree')).toBe('one\ntwo\n\nthree');
    expect(cleanPlantingNote('a\u0000b\u0007c\u001bd​e‮f\u0085g')).toBe('abcdefg');
  });

  it('leaves markup alone as plain text (the page renders it as text, never as HTML)', () => {
    expect(cleanPlantingNote('<b>water</b> & "weed"')).toBe('<b>water</b> & "weed"');
  });
});

describe('migrateGarden and notes', () => {
  it('leaves a garden saved before notes existed without any note field', () => {
    const g = sampleGarden(new Date(2025, 0, 10));
    const m = migrateGarden(g, new Date(2025, 0, 10));
    for (const b of m.beds) for (const p of b.plantings) expect('note' in p).toBe(false);
    expect(m.beds[0].plantings.length).toBe(g.beds[0].plantings.length);
  });

  it('keeps a good note, tidies a messy one, and drops empty or non-text ones', () => {
    const m = migrateGarden(withNotes(['  Sungold, from Mom  ', '', '   ', 42, 'x'.repeat(800)]), new Date(2025, 0, 10));
    const [a, b, c, d, e] = notesOf(m);
    expect(a).toBe('Sungold, from Mom');
    expect(b).toBeUndefined();
    expect(c).toBeUndefined();
    expect(d).toBeUndefined();
    expect(e).toHaveLength(500);
    expect(m.beds[0].plantings.slice(0, 4).some((p) => 'note' in p && p.note === undefined)).toBe(false);
  });

  it('is idempotent', () => {
    const once = migrateGarden(withNotes(['  hello\r\n\r\n\r\n\r\nworld ']), new Date(2025, 0, 10));
    expect(migrateGarden(once, new Date(2025, 0, 10))).toEqual(once);
  });

  it('does not disturb the rest of a planting', () => {
    const g = withNotes(['hi']);
    const m = migrateGarden(g, new Date(2025, 0, 10));
    expect(m.beds[0].plantings[0]).toEqual(g.beds[0].plantings[0]);
  });
});

describe('notes through the server', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jardin-note-'));
  const port = 20000 + Math.floor(Math.random() * 2000);
  const base = `http://127.0.0.1:${port}/api/`;
  let proc: ChildProcess;
  const get = async (p: string) => (await fetch(base + p)).json();
  const save = async (g: Garden) => {
    const { updatedAt } = await get('garden/version');
    const r = await fetch(base + 'garden', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Jardin-Base': updatedAt }, body: JSON.stringify(g) });
    return { status: r.status, body: await r.json() };
  };

  beforeAll(async () => {
    const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dir, PORT: String(port) };
    for (const k of ['HA_URL', 'HA_TOKEN', 'SUPERVISOR_TOKEN', 'PUSHOVER_TOKEN', 'PUSHOVER_USER']) delete env[k];
    proc = spawn(process.execPath, ['server/index.ts'], { env, stdio: 'ignore' });
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(base + 'health')).ok) return;
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('server did not start');
  }, 20000);

  afterAll(() => {
    proc?.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  it('adds, changes and clears a note, and the file on disk agrees', async () => {
    const g: Garden = await get('garden');
    const id = g.beds[0].plantings[0].id;
    const edit = (note: string | undefined): Garden => ({ ...g, beds: g.beds.map((b, i) => (i ? b : { ...b, plantings: b.plantings.map((p) => (p.id === id ? { ...p, note } : p)) })) });
    const noteOf = async () => ((await get('garden')) as Garden).beds[0].plantings.find((p) => p.id === id)!.note;

    expect(await noteOf()).toBeUndefined();
    expect((await save(edit('  first note  '))).status).toBe(200);
    expect(await noteOf()).toBe('first note');
    expect((await save(edit('second\n\n\n\nnote'))).status).toBe(200);
    expect(await noteOf()).toBe('second\n\nnote');
    expect((await save(edit('x'.repeat(2000)))).status).toBe(200);
    expect(await noteOf()).toHaveLength(500);
    expect((await save(edit(undefined))).status).toBe(200);
    expect(await noteOf()).toBeUndefined();
    expect((await save(edit('   '))).status).toBe(200);
    expect(await noteOf()).toBeUndefined();

    const onDisk = JSON.parse(readFileSync(join(dir, 'garden.json'), 'utf8')) as Garden;
    expect('note' in onDisk.beds[0].plantings.find((p) => p.id === id)!).toBe(false);
  });

  it('survives a restart-style reload: a note saved is still there, and bad ones never reach the file', async () => {
    const g: Garden = await get('garden');
    const bad = { ...g, beds: g.beds.map((b, i) => (i ? b : { ...b, plantings: b.plantings.map((p, j) => (j === 0 ? { ...p, note: { evil: true } } : j === 1 ? { ...p, note: 'keep me' } : p)) })) };
    expect((await save(bad as unknown as Garden)).status).toBe(200);
    const onDisk = JSON.parse(readFileSync(join(dir, 'garden.json'), 'utf8')) as Garden;
    expect('note' in onDisk.beds[0].plantings[0]).toBe(false);
    expect(onDisk.beds[0].plantings[1].note).toBe('keep me');
  });
});
