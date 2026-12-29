// Today's list, notifications, and planning advice from Claude.
import { ADVICE_SCHEMA, AdviceError, buildPrompt, parseAdvice, sanitizeAdviceRequest } from '../../src/core/planning/advice.ts';
import { computeAgenda } from '../agenda/agenda.ts';
import { HttpError } from '../http/errors.ts';
import type { Router } from '../http/router.ts';
import type { Services } from '../app.ts';

/** The advice rules know nothing of HTTP beyond the status they suggest. */
function checked<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    throw e instanceof AdviceError ? new HttpError(e.status, e.message) : e;
  }
}

export function assistantRoutes(router: Router, services: Services) {
  const { claude, notifier, pushover } = services;
  router
    .on('GET', '/api/agenda', () => computeAgenda({ ...services, garden: services.garden.current }))
    .on('GET', '/api/notify/status', () => notifier.status())
    .on('POST', '/api/notify/test', () => notifier.sendDigestNow())
    .on('GET', '/api/pushover', () => pushover.status())
    .on('PUT', '/api/pushover', async ({ body }) => pushover.configure(await body()))
    .on('GET', '/api/claude/status', ({ query }) => claude.status(query.get('refresh') === '1'))
    // The page sends garden facts only (see AdviceRequest); whatever comes back is reduced to catalogue crops
    // and sane numbers before the page sees it.
    .on('POST', '/api/plan/advise', async ({ body }) => {
      const { request: asked } = await body();
      const request = checked(() => sanitizeAdviceRequest(asked));
      const st = await claude.status();
      if (!st.available) throw new HttpError(503, st.message, { code: st.reason ?? 'unavailable' });
      const { system, user } = buildPrompt(request);
      const answer = await claude.ask(system, user, ADVICE_SCHEMA);
      return { advice: checked(() => parseAdvice(answer, request)) };
    });
}
