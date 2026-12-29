// Starting, stopping and asking a Jardin server from a step.
import { expect } from 'vitest';
import { request } from 'node:http';
import type { Bed, Garden } from '../../../src/core/model/types.ts';
import { removeDir, startApp, tempDir, type TestApp, type TestAppOptions } from '../../support/app.ts';
import { createOutside } from '../../support/outside.ts';
import type { World } from '../steps.ts';

export const app = (w: World): TestApp => w.app;

/** Start Jardin, or start it again on the same data and in the same outside world. */
export async function start(w: World, options: TestAppOptions = {}): Promise<void> {
  if (!w.dataDir) {
    w.dataDir = tempDir('spec');
    w.outside = createOutside();
    w.cleanup.push(() => removeDir(w.dataDir));
    w.cleanup.push(() => stop(w));
  }
  w.options = { ...w.options, ...options };
  w.app = await startApp({ ...w.options, dataDir: w.dataDir, outside: w.outside });
  delete w.options.garden;
}

export async function stop(w: World, how: { crash?: boolean } = {}): Promise<void> {
  const running = w.app as TestApp | undefined;
  w.app = undefined;
  await running?.stop(how);
}

/** Ask the server something, and remember the answer for the next step. */
export async function ask(w: World, method: string, path: string, body?: unknown, headers?: Record<string, string>) {
  w.answer = await app(w).api(method, path, body, headers);
  return w.answer as Awaited<ReturnType<TestApp['api']>>;
}

/** Ask for an address exactly as written: `fetch` would tidy up "/../" first. */
export const askRaw = (base: string, path: string) =>
  new Promise<{ status: number; type: string; text: string }>((resolve, reject) => {
    const { hostname, port } = new URL(base);
    request({ hostname, port, path }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c)).on('end', () => resolve({ status: res.statusCode!, type: String(res.headers['content-type']), text }));
    }).on('error', reject).end();
  });

export const garden = async (w: World): Promise<Garden> => (await app(w).api('GET', '/api/garden')).json;
export async function bedNamed(w: World, name: string): Promise<Bed> {
  const found = (await garden(w)).beds.find((b) => b.name === name);
  expect(found, name).toBeTruthy();
  return found!;
}
/** The garden with one bed changed. */
export const withBed = (g: Garden, name: string, change: (b: Bed) => Bed): Garden => ({ ...g, beds: g.beds.map((b) => (b.name === name ? change(b) : b)) });

/** A message a person can act on: a sentence, and nothing of the program's insides. */
export function fitToRead(text: unknown) {
  expect(text).toBeTypeOf('string');
  expect((text as string).length).toBeGreaterThan(8);
  expect(text).not.toMatch(/undefined|\[object|TypeError|ENOENT|\n\s+at |node:|[\\/](server|src)[\\/]/);
}
