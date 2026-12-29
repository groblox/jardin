/** An error with the HTTP status it means and a message fit to show. */
export class HttpError extends Error {
  status: number;
  /** More fields for the JSON answer. */
  extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const notFound = (message = 'Not found') => new HttpError(404, message);
/** A service behind Jardin (Home Assistant, the weather, a map) failed or didn't answer. */
export const badGateway = (message: string) => new HttpError(502, message);

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
