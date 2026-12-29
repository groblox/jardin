// The real server on a free port, with a temporary data folder and the made-up outside world.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Garden } from '../../src/core/model/types.ts';
import { createApp } from '../../server/app.ts';
import { readConfig, type Config } from '../../server/config.ts';
import { createOutside, HA_TOKEN, HA_URL, type OutsideWorld } from './outside.ts';

export const tempDir = (name = 'test') => mkdtempSync(join(tmpdir(), `jardin-${name}-`));
export const removeDir = (dir: string) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

export interface TestAppOptions {
  outside?: OutsideWorld;
  dataDir?: string;
  garden?: Garden;
  config?: Partial<Config>;
  /** Start with Home Assistant connected. */
  connected?: boolean;
}

export type TestApp = Awaited<ReturnType<typeof startApp>>;

export async function startApp({ outside = createOutside(), dataDir = tempDir('app'), garden, config: overrides, connected }: TestAppOptions = {}) {
  if (garden) {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'garden.json'), JSON.stringify(garden));
  }
  const config: Config = { ...readConfig({}, process.cwd()), dataDir, ...overrides };
  if (connected) config.homeAssistant = { supervisorToken: '', url: HA_URL, token: HA_TOKEN };
  const app = await createApp(config, outside);
  await app.start();
  const server = createServer((req, res) => void app.handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function api(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(base + path, { method, body: body === undefined || typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: res.status, json, text, headers: res.headers };
  }

  return {
    app, outside, dataDir, base, api, config,
    /** Save the garden as a client that has the latest version would. */
    async saveGarden(change: (g: Garden) => Garden) {
      const g = (await api('GET', '/api/garden')).json as Garden;
      return api('PUT', '/api/garden', change(structuredClone(g)), { 'X-Jardin-Base': g.updatedAt });
    },
    /** Stop as a signal would (valves close), or `crash` without a word. */
    async stop({ crash = false } = {}) {
      if (!crash) await app.stop();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    },
  };
}
