// POST /org/events/:id/cancel (R11, R13): requireOrganizer + loadOwnedEvent (evento de outro
// organizador ou inexistente → 404 sem dados; participante → 403; visitante → login).
import { requireOrganizer } from '../../auth/guards.js';
import { setFlash } from '../../web/flash.js';
import { eventNotFound, loadOwnedEvent } from '../events/index.js';
import type { FeaturePlugin } from '../types.js';
import { cancelEvent } from './service.js';

export const CANCEL_MSG = {
  done: (refunded: number, cancelled: number) =>
    `Evento cancelado. ${refunded} ingressos estornados e ${cancelled} cancelados.`,
  notPublished: 'Só eventos publicados podem ser cancelados',
  alreadyCancelled: 'Evento já cancelado',
} as const;

export const cancellationRoutes: FeaturePlugin = async (app) => {
  app.post('/org/events/:id/cancel', { preHandler: [requireOrganizer, loadOwnedEvent] }, async (request, reply) => {
    const event = request.ownedEvent!;
    const result = await cancelEvent(app.db, request.user!.id, event.id);
    if (!result.ok && result.error === 'not_found') return eventNotFound(request, reply);
    setFlash(
      reply,
      result.ok
        ? CANCEL_MSG.done(result.refunded, result.cancelled)
        : result.status === 'cancelled'
          ? CANCEL_MSG.alreadyCancelled
          : CANCEL_MSG.notPublished,
    );
    return reply.redirect(`/org/events/${event.id}`, 302);
  });
};
