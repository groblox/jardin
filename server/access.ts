// Who may talk to the API.
//
// - The server listens on 127.0.0.1 unless HOST says otherwise (the Docker image and the Home
//   Assistant add-on set HOST=0.0.0.0, which they need for port mapping / ingress).
// - Set JARDIN_TOKEN to use it from other devices: every /api request must then carry the token,
//   either as `Authorization: Bearer <token>` or as the session cookie that `POST /api/login` sets.
//   (A cookie, because <img src="api/photos/…"> can't send headers.) The token travels in clear text
//   over plain http: fine for a home network, not for the internet — put it behind HTTPS for that.
// - With no token and a loopback-only bind, requests whose Host header isn't localhost are refused,
//   so a web page can't reach the server through a DNS-rebinding trick.
// - /api/health is always open: the page uses it to find out whether to ask for the token.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export const HOST = process.env.HOST?.trim() || '127.0.0.1';
export const TOKEN = process.env.JARDIN_TOKEN?.trim() || '';
const COOKIE = 'jardin_session';

export const isLoopbackHost = (h: string) => h === 'localhost' || h === '::1' || h === '127.0.0.1' || h.startsWith('127.');
export const loopbackOnly = isLoopbackHost(HOST);
/** Running as a Home Assistant add-on: the Supervisor's ingress already authenticates the user. */
export const behindIngress = !!process.env.SUPERVISOR_TOKEN;

const sha = (s: string) => createHash('sha256').update(s).digest();
const sessionValue = (token: string) => sha('jardin-session:' + token).toString('hex');
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

export const tokenMatches = (candidate: unknown) => TOKEN !== '' && typeof candidate === 'string' && same(sha(candidate), sha(TOKEN));

const cookieOf = (req: IncomingMessage, name: string) => {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
};

/** The caller has proved it knows the token (always true when none is set). */
export function isAuthorized(req: IncomingMessage): boolean {
  if (!TOKEN) return true;
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && /^Bearer /i.test(auth) && tokenMatches(auth.slice(7).trim())) return true;
  const c = cookieOf(req, COOKIE);
  return c != null && same(Buffer.from(c), Buffer.from(sessionValue(TOKEN)));
}

export const sessionCookie = () => `${COOKIE}=${sessionValue(TOKEN)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`;

/** For a loopback-only server with no token: is the Host header one a local browser would send? */
export function hostLooksLocal(req: IncomingMessage): boolean {
  const raw = String(req.headers.host ?? '');
  const host = raw.startsWith('[') ? raw.slice(1, raw.indexOf(']')) : raw.replace(/:\d+$/, '');
  return isLoopbackHost(host.toLowerCase());
}

// Wrong-token attempts: at most 10 a minute, so the token can't be guessed by brute force.
let failures: number[] = [];
export function loginAllowed(): boolean {
  const now = Date.now();
  failures = failures.filter((t) => now - t < 60_000);
  return failures.length < 10;
}
export const noteLoginFailure = () => failures.push(Date.now());

/** What to print at start-up, if anything worth a warning. */
export function exposureWarning(): string | null {
  if (loopbackOnly || TOKEN || behindIngress) return null;
  return `WARNING: listening on ${HOST} without JARDIN_TOKEN. Anyone who can reach this port can open your valves and replace your garden. Set JARDIN_TOKEN to a long random string, or unset HOST to listen on this computer only.`;
}
