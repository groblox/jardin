// Jardin's server: a JSON API and the built page, on node:http. See docs/architecture.md.
import { createServer } from 'node:http';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { messageOf } from './http/errors.ts';
import { acquireLock, LockHeldError, releaseLock } from './storage/lock.ts';

const config = readConfig();
const { host, port } = config;

function giveUp(message: string): never {
  console.error(message);
  process.exit(1);
}

// One server per data folder: two would overwrite each other and could both drive the valves.
await acquireLock(config.dataDir, port).catch((e) => giveUp(e instanceof LockHeldError ? e.message : `Couldn't start: ${messageOf(e)}`));
process.on('exit', releaseLock);
// A stray rejection must not end the process: it also closes the valves.
process.on('unhandledRejection', (e) => console.error('Unhandled rejection:', messageOf(e)));

const app = await createApp(config).catch((e) => giveUp(messageOf(e)));
await app.start();

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    void app.stop().finally(() => process.exit(0));
  });

createServer((req, res) => void app.handle(req, res))
  .on('error', (e: NodeJS.ErrnoException) =>
    giveUp(e.code === 'EADDRINUSE' ? `Port ${port} is already in use by another program (HOST=${host}). Set PORT to a free one.` : `Server error: ${e.message}`))
  .listen(port, host, () => {
    console.log(`Jardin listening on http://${host.startsWith('127.') ? 'localhost' : host}:${port}${config.token ? ' (access token required)' : ''}`);
    if (app.warning) console.warn(app.warning);
  });
