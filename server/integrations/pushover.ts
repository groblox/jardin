// Pushover notifications (https://pushover.net/api). The app token and user key stay on the server
// (data/pushover.json, or PUSHOVER_TOKEN and PUSHOVER_USER) and are never sent to the browser.
import type { Config } from '../config.ts';
import { badGateway, badRequest } from '../http/errors.ts';
import type { JsonFiles } from '../storage/files.ts';

const FILE = 'pushover.json';

interface Keys {
  token?: string;
  user?: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export type Pushover = Awaited<ReturnType<typeof createPushover>>;

export async function createPushover({ config, files, fetchFn }: { config: Config['pushover']; files: JsonFiles; fetchFn: typeof fetch }) {
  const saved = await files.read<Keys>(FILE, {});
  let keys: Keys = { token: config.token ?? saved.token, user: config.user ?? saved.user };
  const status = () => ({ configured: !!(keys.token && keys.user), hasToken: !!keys.token, hasUser: !!keys.user });

  return {
    status,

    /** Blank fields keep the saved value; `clear` removes both. */
    async configure(next: { token?: unknown; user?: unknown; clear?: unknown }) {
      keys = next.clear ? {} : { token: text(next.token) || keys.token, user: text(next.user) || keys.user };
      await files.write(FILE, keys);
      return status();
    },

    async send(title: string, message: string, link?: { url: string; title: string }) {
      if (!keys.token || !keys.user) throw badRequest('Pushover is not set up: add the app token and user key in Settings.');
      const form = new URLSearchParams({ token: keys.token, user: keys.user, title: title.slice(0, 250), message: (message || ' ').slice(0, 1024), priority: '0' });
      if (link) {
        form.set('url', link.url.slice(0, 512));
        form.set('url_title', link.title.slice(0, 100));
      }
      const res = await fetchFn('https://api.pushover.net/1/messages.json', { method: 'POST', body: form, signal: AbortSignal.timeout(15_000) }).catch(() => {
        throw badGateway('Pushover didn’t answer. Try again in a few minutes.');
      });
      const out = (await res.json().catch(() => ({}))) as { status?: number; errors?: string[] };
      if (!res.ok || out.status !== 1) throw badGateway(`Pushover: ${out.errors?.join('; ') || `HTTP ${res.status}`}`);
    },
  };
}
