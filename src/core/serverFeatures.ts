// What the Jardin server can do, by name. The server lists these in `GET /api/health`; the page was
// built against the same list, so a server that is older than the page (not restarted after an
// update) is missing some, and the page can say so instead of silently losing protections.
//
// Adding a feature: add a line here (and its label), build the server side — both sides pick it up.
// Servers that predate this file answer `{ ok: true }` only, so every feature reads as missing.

export const APP_VERSION = '0.5.0';

export const SERVER_FEATURES = {
  'garden-version': 'save-conflict detection (two devices editing at once)',
  backups: 'automatic backups of the garden',
  'safe-requests': 'protection against malformed requests crashing the server',
  'required-base': 'refusing saves that don’t say which version they are based on',
  'single-instance': 'a guard against two servers using the same data folder',
  'plan-advice': 'asking Claude to size and suggest crops for Auto-fill',
  'stale-bed-sensors': 'ignoring stale soil-moisture readings when watering',
  'photo-trash': 'keeping deleted sky photos so undo and restore can bring them back',
} as const;

export type ServerFeature = keyof typeof SERVER_FEATURES;

export interface ServerHealth {
  ok: true;
  version?: string;
  /** ISO time the server process started. */
  startedAt?: string;
  features?: string[];
  /** The server wants a token (JARDIN_TOKEN): the page must sign in before any other call works. */
  authRequired?: boolean;
}

/** Features this page relies on that the server did not report, in plain words. */
export function missingServerFeatures(health: { features?: unknown } | null | undefined): string[] {
  const have = new Set(Array.isArray(health?.features) ? (health!.features as unknown[]).filter((f): f is string => typeof f === 'string') : []);
  return (Object.keys(SERVER_FEATURES) as ServerFeature[]).filter((f) => !have.has(f)).map((f) => SERVER_FEATURES[f]);
}
