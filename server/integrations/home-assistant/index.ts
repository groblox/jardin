// Home Assistant, in one of three modes:
//  - addon:  running as a Home Assistant add-on (the Supervisor injects a token)
//  - manual: an address and a long-lived access token, from the Settings page or the environment
//  - demo:   nothing connected; see demo.ts
//
// What Jardin may do there is a short list: read states and history, switch a valve, send a notification,
// and publish its own sensors. There is no way through here to call anything else.
import { entityReading, type EntityReading } from '../../../src/core/water/sensors.ts';
import { isValveEntity } from '../../../src/core/water/valves.ts';
import type { Config } from '../../config.ts';
import { badRequest, messageOf } from '../../http/errors.ts';
import type { JsonFiles } from '../../storage/files.ts';
import { createClient, type HistoryPoint } from './client.ts';
import { createDemo } from './demo.ts';
import type { HaEntity } from './entity.ts';

export type HaMode = 'addon' | 'manual' | 'demo';

interface SavedConnection {
  url?: string;
  token?: string;
}

const SECRETS = 'secrets.json';
const NOTIFIERS = new Set(['notify', 'persistent_notification', 'telegram_bot']);
/** What the page may list: things that measure, and things that could be a valve. */
const LISTED = /^(sensor|binary_sensor|switch|valve|input_boolean)\./;

export type HomeAssistant = Awaited<ReturnType<typeof connectHomeAssistant>>;

export async function connectHomeAssistant({ config, files, fetchFn, now }: { config: Config['homeAssistant']; files: JsonFiles; fetchFn: typeof fetch; now: () => number }) {
  const saved = await files.read<SavedConnection>(SECRETS, {});
  let connection: SavedConnection = { url: config.url ?? saved.url, token: config.token ?? saved.token };

  const mode = (): HaMode => (config.supervisorToken ? 'addon' : connection.url && connection.token ? 'manual' : 'demo');
  const client = createClient(
    () => (config.supervisorToken ? { base: 'http://supervisor/core', token: config.supervisorToken } : { base: connection.url!, token: connection.token! }),
    fetchFn,
  );
  const demo = createDemo(now);
  const isDemo = () => mode() === 'demo';

  async function status() {
    const m = mode();
    const url = m === 'manual' ? connection.url : undefined;
    if (m === 'demo') return { mode: m, ok: true, url };
    try {
      return { mode: m, ok: true, version: await client.version(), url };
    } catch (e) {
      return { mode: m, ok: false, error: messageOf(e), url };
    }
  }

  return {
    mode,
    status,

    /** A blank token keeps the saved one; a blank address disconnects. */
    async configure(next: { url?: unknown; token?: unknown }) {
      if (next.url != null && typeof next.url !== 'string') throw badRequest('The Home Assistant address must be text');
      if (next.token != null && typeof next.token !== 'string') throw badRequest('The access token must be text');
      const url = next.url?.trim().replace(/\/+$/, '');
      if (url && !/^https?:\/\/[^/\s]+/i.test(url)) throw badRequest('The Home Assistant address must start with http:// or https://');
      connection = { url, token: next.token?.trim() || connection.token };
      await files.write(SECRETS, connection);
      return status();
    },

    async states(): Promise<HaEntity[]> {
      return (isDemo() ? demo.states() : await client.states()).filter((e) => LISTED.test(e.entity_id));
    },

    /**
     * An entity's number together with when it was last heard from (undefined = no such entity, or no answer).
     * Check its age (`checkReading`, `freshValues`) before acting on the value.
     */
    async read(id: string | undefined): Promise<EntityReading | undefined> {
      if (!id) return undefined;
      const s = isDemo() ? demo.state(id) : await client.state(id).catch(() => null);
      return s ? entityReading(s) : undefined;
    },

    async history(id: string, hours: number): Promise<HistoryPoint[]> {
      const since = now() - hours * 3_600_000;
      return isDemo() ? demo.history(id, since) : client.history(id, since);
    },

    /** Open or close a valve. The last line of defence: nothing but a switch, valve or helper is ever touched. */
    async setValve(id: string, open: boolean): Promise<void> {
      if (!isValveEntity(id)) throw badRequest(`${id} isn’t a valve: use a switch.*, valve.* or input_boolean.* entity`);
      if (isDemo()) return demo.setSwitch(id, open);
      const domain = id.split('.')[0];
      const service = domain === 'valve' ? (open ? 'open_valve' : 'close_valve') : open ? 'turn_on' : 'turn_off';
      await client.service(domain, service, { entity_id: id });
    },

    /** Send a message through a notify service (demo mode prints it). */
    async notify(service: string, data: Record<string, unknown>): Promise<void> {
      const [domain, name] = service.includes('.') ? service.split('.', 2) : ['notify', service];
      if (!NOTIFIERS.has(domain)) throw badRequest(`${service} isn’t a notification service: use one that starts with notify.`);
      if (isDemo()) console.log(`[demo] ${domain}.${name}`, JSON.stringify(data).slice(0, 300));
      else await client.service(domain, name, data);
    },

    /** Create or update one of Jardin's own sensors (it lasts until Home Assistant restarts; we publish regularly). */
    async publishSensor(name: string, state: string | number, attributes: Record<string, unknown>): Promise<void> {
      if (!isDemo()) await client.publish(`sensor.jardin_${name}`, String(state), attributes);
    },
  };
}
