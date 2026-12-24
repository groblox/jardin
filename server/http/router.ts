// A small router: method + path pattern → handler. A handler returns the JSON to send, or a `Reply` when it
// needs its own status, headers or bytes.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MAX_REQUEST_BYTES } from '../../src/core/gardenfile/fullbackup.ts';
import { HttpError, badRequest, notFound } from './errors.ts';

export class Reply {
  status: number;
  body: unknown;
  headers: Record<string, string>;
  constructor(status: number, body: unknown, headers: Record<string, string> = {}) {
    this.status = status;
    this.body = body;
    this.headers = headers;
  }
}

export interface Context {
  req: IncomingMessage;
  params: Record<string, string>;
  query: URLSearchParams;
  /** The JSON body. Every route reads fields off it, so `null`, a bare value or nothing count as an empty object. */
  body(): Promise<Record<string, unknown>>;
}

export type Handler = (ctx: Context) => unknown;

interface Route {
  method: string;
  pattern: RegExp;
  names: string[];
  handler: Handler;
}

export class Router {
  private routes: Route[] = [];

  on(method: string, path: string, handler: Handler): this {
    const names = [...path.matchAll(/:([a-z]+)/gi)].map((m) => m[1]);
    const source = path.replace(/\./g, '\\.').replace(/:[a-z]+/gi, '([^/]+)');
    this.routes.push({ method, pattern: new RegExp(`^${source}$`), names, handler });
    return this;
  }

  /** Answer an /api request, or throw the HttpError that says why not. */
  async handle(req: IncomingMessage, path: string, query: URLSearchParams): Promise<unknown> {
    for (const r of this.routes) {
      const m = r.method === req.method ? r.pattern.exec(path) : null;
      if (!m) continue;
      const params = Object.fromEntries(r.names.map((n, i) => [n, decode(m[i + 1])]));
      return r.handler({ req, params, query, body: () => readBody(req) });
    }
    throw notFound();
  }
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    throw badRequest('Bad request path');
  }
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    // An oversized body is still read (and dropped): leaving the loop early closes the connection, and the
    // sender can see it break instead of this message. Far beyond the limit, just hang up.
    if (size <= MAX_REQUEST_BYTES) chunks.push(c);
    else if (size > 4 * MAX_REQUEST_BYTES) break;
  }
  if (size > MAX_REQUEST_BYTES) throw new HttpError(413, `Too large: the server accepts at most ${MAX_REQUEST_BYTES / 1_000_000} MB per request`);
  if (!chunks.length) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return value && typeof value === 'object' ? value : {};
  } catch {
    throw badRequest('Request body is not valid JSON');
  }
}

export function send(res: ServerResponse, reply: Reply) {
  const { status, body, headers } = reply;
  if (Buffer.isBuffer(body)) {
    res.writeHead(status, headers);
    res.end(body);
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

/** A number from the query string, or a 400 that names it. */
export function numberParam(query: URLSearchParams, name: string, max = Infinity): number {
  const raw = query.get(name);
  const v = raw == null || raw.trim() === '' ? NaN : Number(raw);
  if (!Number.isFinite(v)) throw badRequest(`Missing or bad ${name}`);
  if (Math.abs(v) > max) throw badRequest(`${name} must be between -${max} and ${max}`);
  return v;
}

/** The `lat` and `lon` of a request: numbers, and somewhere on Earth. */
export const placeParam = (query: URLSearchParams) => ({ lat: numberParam(query, 'lat', 90), lon: numberParam(query, 'lon', 180) });
