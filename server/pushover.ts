// Pushover notifications (https://pushover.net/api). The app token and user key are kept on the server
// (data/pushover.json, or PUSHOVER_TOKEN / PUSHOVER_USER env vars) and never sent to the browser.
import { readJson, writeJson } from './store.ts';

interface PushoverConfig {
  token?: string;
  user?: string;
}

let cfg: PushoverConfig = {};

export async function loadPushover() {
  const saved = await readJson<PushoverConfig>('pushover.json', {});
  cfg = { token: process.env.PUSHOVER_TOKEN ?? saved.token, user: process.env.PUSHOVER_USER ?? saved.user };
}

/** Blank fields keep the saved value; `clear` removes both. */
export async function savePushover(next: PushoverConfig & { clear?: boolean }) {
  cfg = next.clear ? {} : { token: next.token?.trim() || cfg.token, user: next.user?.trim() || cfg.user };
  await writeJson('pushover.json', cfg);
  return pushoverStatus();
}

export const pushoverReady = () => !!(cfg.token && cfg.user);

export function pushoverStatus() {
  return { configured: pushoverReady(), hasToken: !!cfg.token, hasUser: !!cfg.user };
}

export async function sendPushover(title: string, message: string, priority = 0, link?: { url: string; title: string }) {
  if (!pushoverReady()) throw new Error('Pushover is not set up: add the app token and user key in Settings.');
  const form = new URLSearchParams({
    token: cfg.token!,
    user: cfg.user!,
    title: title.slice(0, 250),
    message: (message || ' ').slice(0, 1024),
    priority: String(priority),
  });
  // Tapping the notification opens this (https://pushover.net/api#urls).
  if (link) {
    form.set('url', link.url.slice(0, 512));
    form.set('url_title', link.title.slice(0, 100));
  }
  const res = await fetch('https://api.pushover.net/1/messages.json', { method: 'POST', body: form, signal: AbortSignal.timeout(15000) });
  const out = (await res.json().catch(() => ({}))) as { status?: number; errors?: string[] };
  if (!res.ok || out.status !== 1) throw new Error(`Pushover: ${out.errors?.join('; ') || `HTTP ${res.status}`}`);
}
