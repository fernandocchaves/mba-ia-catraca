// POST /org/events/:id/checkin — organizador dono (R13) informa o código; a mensagem do R10
// volta como flash na página de gestão (POST → 302 → GET).
import { requireOrganizer } from '../../auth/guards.js';
import { setFlash } from '../../web/flash.js';
import { loadOwnedEvent } from '../events/index.js';
import type { FeaturePlugin } from '../types.js';
import { CHECKIN_MESSAGES, checkIn } from './service.js';

function readCode(body: unknown): string {
  const v = body && typeof body === 'object' ? (body as Record<string, unknown>).code : undefined;
  const first = Array.isArray(v) ? v[0] : v;
  return first == null ? '' : String(first);
}

export const checkinRoutes: FeaturePlugin = async (app) => {
  app.post('/org/events/:id/checkin', { preHandler: [requireOrganizer, loadOwnedEvent] }, async (request, reply) => {
    const event = request.ownedEvent!;
    const result = await checkIn(app.db, event.id, readCode(request.body));
    setFlash(reply, CHECKIN_MESSAGES[result]);
    return reply.redirect(`/org/events/${event.id}`, 302);
  });
};
