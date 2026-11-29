// Settings: each integration card folds to a one-line status. It opens by itself only when it needs
// attention or isn't set up yet; `attention: null` means "don't know yet" (still checking), which keeps it shut.
import type { NotifySettings } from '../core/types.ts';
import type { ClaudeStatusInfo, HaStatus } from './api.ts';

export interface CardStatus {
  /** What the folded card says after its title, e.g. "connected · HA 2026.11". */
  text: string;
  /** Open it unasked: something is wrong or not set up. null = still checking. */
  attention: boolean | null;
  tone: 'good' | 'warning' | 'critical' | 'info';
}

export function haCardStatus(server: boolean, s: HaStatus | null): CardStatus {
  if (!server) return { text: 'needs the Jardin server', attention: false, tone: 'info' };
  if (!s) return { text: 'checking…', attention: null, tone: 'info' };
  if (s.mode === 'demo') return { text: 'not connected (demo mode)', attention: true, tone: 'warning' };
  if (!s.ok) return { text: 'can’t connect', attention: true, tone: 'critical' };
  return { text: `connected${s.mode === 'addon' ? ' as an add-on' : ''}${s.version ? ` · HA ${s.version}` : ''}`, attention: false, tone: 'good' };
}

export function sensorsCardStatus(linked: number, error: string | null, loaded: boolean): CardStatus {
  if (error) return { text: 'can’t read Home Assistant', attention: true, tone: 'critical' };
  if (linked) return { text: `${linked} linked`, attention: false, tone: 'good' };
  if (!loaded) return { text: 'checking…', attention: null, tone: 'info' };
  return { text: 'none linked', attention: true, tone: 'info' };
}

export function notifyCardStatus(n: NotifySettings, status: { lastError?: string } | null): CardStatus {
  const via = n.via === 'pushover' ? 'Pushover' : n.service ? n.service.replace(/^notify\./, '') : 'Home Assistant';
  const what = [n.dailyDigest && `digest ${n.digestHour}:00`, n.frostAlerts && 'frost alerts'].filter(Boolean).join(', ');
  if (status?.lastError) return { text: `${via} · last send failed`, attention: true, tone: 'critical' };
  if (!what) return { text: 'off', attention: false, tone: 'info' };
  return { text: `${via} · ${what}`, attention: status ? false : null, tone: 'good' };
}

export function claudeCardStatus(server: boolean, s: ClaudeStatusInfo | null, error: string | null): CardStatus {
  if (!server) return { text: 'needs the Jardin server', attention: false, tone: 'info' };
  if (error) return { text: 'couldn’t check', attention: true, tone: 'critical' };
  if (!s) return { text: 'checking…', attention: null, tone: 'info' };
  if (s.available) return { text: s.method === 'api' ? 'ready (API key)' : 'signed in', attention: false, tone: 'good' };
  return { text: s.reason === 'not-installed' ? 'not installed' : s.reason === 'not-signed-in' ? 'not signed in' : 'not available', attention: true, tone: 'warning' };
}
