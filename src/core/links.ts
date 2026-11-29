// Deep links into the app: `#/water?bed=<id>`, `#/beds?bed=<id>&season=2027`. The page reads its own
// address on load (so a notification can open the right page) and keeps it up to date as you move
// around (so a bookmark or a shared link lands where you were). The part after # never reaches the
// server, so it works under any path prefix (Home Assistant ingress).
import type { Garden } from './types.ts';

export const LINK_TABS = ['today', 'site', 'beds', 'plan', 'water', 'health', 'forecast', 'journal', 'settings'] as const;
export type LinkTab = (typeof LINK_TABS)[number];

export interface LinkTarget {
  tab: LinkTab;
  bed?: string;
  season?: number;
}

const BED_TABS = new Set<LinkTab>(['beds', 'water']);
const SEASON_TABS = new Set<LinkTab>(['beds', 'plan']);

export const tabUsesBed = (t: LinkTab) => BED_TABS.has(t);
export const tabUsesSeason = (t: LinkTab) => SEASON_TABS.has(t);

/** `#/water?bed=b1` — bed and season only where the page uses them. */
export function buildHash(t: LinkTarget): string {
  const q = new URLSearchParams();
  if (t.bed && BED_TABS.has(t.tab)) q.set('bed', t.bed);
  if (t.season != null && SEASON_TABS.has(t.tab)) q.set('season', String(t.season));
  const qs = q.toString();
  return `#/${t.tab}${qs ? `?${qs}` : ''}`;
}

/** The target a hash names, or null if it isn't one of ours (or names a page that doesn't exist). */
export function parseHash(hash: string): LinkTarget | null {
  const m = /^#\/?([a-z]+)(?:\?(.*))?$/.exec(hash.trim());
  if (!m || !(LINK_TABS as readonly string[]).includes(m[1])) return null;
  const tab = m[1] as LinkTab;
  const q = new URLSearchParams(m[2] ?? '');
  const out: LinkTarget = { tab };
  const bed = q.get('bed');
  if (bed && BED_TABS.has(tab)) out.bed = bed;
  const season = Number(q.get('season'));
  if (SEASON_TABS.has(tab) && Number.isInteger(season) && season >= 1900 && season <= 2200) out.season = season;
  return out;
}

/** A full address for a notification: the app's address (as typed in Settings) plus the hash. Undefined if there is no usable address. */
export function appLink(base: string | undefined, t: LinkTarget): string | undefined {
  const b = base?.trim() ?? '';
  if (!/^https?:\/\/[^\s/]+/i.test(b)) return undefined;
  return b.replace(/#.*$/, '').replace(/\/*$/, '/') + buildHash(t);
}

/** Where an agenda item should take you. */
export function agendaTarget(it: { category: string; bedId?: string; plantingIds?: string[] }, garden: Garden): LinkTarget {
  if (it.category === 'water') return it.bedId ? { tab: 'water', bed: it.bedId } : { tab: 'water' };
  if (it.category === 'pest' || it.category === 'disease') return { tab: 'health' };
  if (it.bedId) {
    const id = it.plantingIds?.[0];
    const season = id ? garden.beds.flatMap((b) => b.plantings).find((p) => p.id === id)?.season : undefined;
    return { tab: 'beds', bed: it.bedId, ...(season != null ? { season } : {}) };
  }
  if (it.category === 'frost' || it.category === 'heat') return { tab: 'forecast' };
  if (it.category === 'soil' || it.category === 'plan') return { tab: 'beds' };
  if (it.category === 'task') return { tab: 'plan' };
  return { tab: 'today' };
}

/** A notification about one thing opens that thing; about several, Today. */
export function notificationTarget(shown: { category: string; bedId?: string; plantingIds?: string[] }[], garden: Garden): LinkTarget {
  return shown.length === 1 ? agendaTarget(shown[0], garden) : { tab: 'today' };
}
