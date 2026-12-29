// The Home Assistant REST API: one function per thing Jardin needs. Every failure becomes a 502 with a
// sentence that says what to look at; the token is never part of a message.
import { badGateway } from '../../http/errors.ts';
import type { HaEntity } from './entity.ts';

export interface Connection {
  /** Without a trailing slash; "/api" is added. */
  base: string;
  token: string;
}

export interface HistoryPoint {
  t: number;
  v: number;
}

const TIMEOUT_MS = 10_000;

export function createClient(connection: () => Connection, fetchFn: typeof fetch) {
  async function call(path: string, body?: unknown): Promise<unknown> {
    const { base, token } = connection();
    let res: Response;
    let text: string;
    try {
      res = await fetchFn(`${base}/api${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e) {
      // "fetch failed" says nothing to the gardener.
      const slow = e instanceof Error && e.name === 'TimeoutError';
      throw badGateway(slow ? `Home Assistant at ${base} didn’t answer within 10 seconds` : `Can’t reach Home Assistant at ${base}`);
    }
    if (res.status === 401 || res.status === 403) throw badGateway(`Home Assistant ${res.status}: it didn’t accept the access token. Make a new one in your Home Assistant profile.`);
    if (!res.ok) throw badGateway(`Home Assistant ${res.status}: ${text.slice(0, 200)}`);
    try {
      return text ? JSON.parse(text) : null;
    } catch {
      throw badGateway(`${base} answered, but not like Home Assistant. Check the address.`);
    }
  }

  return {
    async version(): Promise<string | undefined> {
      return ((await call('/config')) as { version?: string } | null)?.version;
    },
    async states(): Promise<HaEntity[]> {
      const list = await call('/states');
      return Array.isArray(list) ? (list as HaEntity[]) : [];
    },
    async state(id: string): Promise<HaEntity | null> {
      return (await call(`/states/${encodeURIComponent(id)}`)) as HaEntity | null;
    },
    async service(domain: string, service: string, data: Record<string, unknown>): Promise<void> {
      await call(`/services/${encodeURIComponent(domain)}/${encodeURIComponent(service)}`, data);
    },
    async publish(id: string, state: string, attributes: Record<string, unknown>): Promise<void> {
      await call(`/states/${encodeURIComponent(id)}`, { state, attributes });
    },
    async history(id: string, sinceMs: number): Promise<HistoryPoint[]> {
      const data = (await call(`/history/period/${new Date(sinceMs).toISOString()}?filter_entity_id=${encodeURIComponent(id)}&minimal_response&no_attributes`)) as { state: string; last_changed: string }[][] | null;
      return (data?.[0] ?? []).map((p) => ({ t: Date.parse(p.last_changed), v: parseFloat(p.state) })).filter((p) => Number.isFinite(p.v));
    },
  };
}
