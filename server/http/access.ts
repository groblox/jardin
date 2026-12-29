// Who may talk to the API.
//
// - The server listens on 127.0.0.1 unless HOST says otherwise (the Docker image and the Home Assistant
//   add-on set HOST=0.0.0.0, which they need for port mapping and ingress).
// - With JARDIN_TOKEN set, every /api request must carry the token, either as `Authorization: Bearer <token>`
//   or as the session cookie that `POST /api/login` sets. (A cookie, because <img src="api/photos/…"> can't
//   send headers.) The token travels in clear text over plain http: fine for a home network, not for the
//   internet. Put it behind HTTPS for that.
// - /api/health is always open: the page uses it to find out whether to ask for the token.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Config } from '../config.ts';
import { HttpError } from './errors.ts';
import { Reply } from './router.ts';

const COOKIE = 'jardin_session';
const TRIES_PER_MINUTE = 10;

const sha = (s: string) => createHash('sha256').update(s).digest();
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
const isLoopback = (host: string) => host === 'localhost' || host === '::1' || host.startsWith('127.');

function cookieOf(req: IncomingMessage, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export type Access = ReturnType<typeof createAccess>;

export function createAccess({ host, token, homeAssistant }: Pick<Config, 'host' | 'token' | 'homeAssistant'>, now: () => number) {
  const session = sha('jardin-session:' + token).toString('hex');
  const matches = (candidate: unknown) => token !== '' && typeof candidate === 'string' && same(sha(candidate), sha(token));
  let failures: number[] = [];

  return {
    required: token !== '',

    /** The caller has proved it knows the token (always true when none is set). */
    allows(req: IncomingMessage): boolean {
      if (!token) return true;
      const auth = req.headers.authorization;
      if (typeof auth === 'string' && /^Bearer /i.test(auth) && matches(auth.slice(7).trim())) return true;
      const c = cookieOf(req, COOKIE);
      return c != null && same(Buffer.from(c), Buffer.from(session));
    },

    /** POST /api/login. At most ten wrong tries a minute, so the token can't be guessed by brute force. */
    login(candidate: unknown): Reply {
      if (!token) return new Reply(200, { ok: true });
      failures = failures.filter((t) => now() - t < 60_000);
      if (failures.length >= TRIES_PER_MINUTE) throw new HttpError(429, 'Too many wrong tries. Wait a minute and try again.');
      if (!matches(candidate)) {
        failures.push(now());
        throw new HttpError(401, 'That isn’t the right token.', { auth: true });
      }
      return new Reply(200, { ok: true }, { 'Set-Cookie': `${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000` });
    },

    /** What to print at start-up, if anything worth a warning. The add-on's ingress signs users in itself. */
    warning(): string | null {
      if (isLoopback(host) || token || homeAssistant.supervisorToken) return null;
      return `WARNING: listening on ${host} without JARDIN_TOKEN. Anyone who can reach this port can open your valves and replace your garden. Set JARDIN_TOKEN to a long random string, or unset HOST to listen on this computer only.`;
    },
  };
}
