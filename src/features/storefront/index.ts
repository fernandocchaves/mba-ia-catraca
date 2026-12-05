// F03 — Vitrine (GET /), página do evento com compra (GET /events/:id, POST /events/:id/purchase)
// e "Meus ingressos" (GET /me/tickets). A compra passa sempre por `purchaseTicket` (P-F03-1).
import type { FastifyReply, FastifyRequest } from 'fastify';
import { requireParticipant } from '../../auth/guards.js';
import { getSeatCounts, getSeatCountsForEvents } from '../../domain/seats.js';
import { setFlash } from '../../web/flash.js';
import { renderPage } from '../../web/layout.js';
import { getOnSaleEvent, listOnSaleEvents } from '../events/index.js';
import { listTicketsByUser, purchaseTicket } from '../purchase/index.js';
import type { FeaturePlugin } from '../types.js';
import { eventPage, MSG, myTicketsPage, notAvailablePage, storefrontPage } from './views.js';

type IdParams = { id: string };

function notAvailable(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return renderPage(request, reply, { status: 404, title: MSG.eventNotAvailable, body: notAvailablePage() });
}

/** Página do evento à venda (ou 404). `status`/`errors` para re-render após tentativa de compra. */
async function renderEvent(
  request: FastifyRequest<{ Params: IdParams }>,
  reply: FastifyReply,
  opts: { status?: number; errors?: string[]; cardNumber?: string } = {},
): Promise<FastifyReply> {
  const db = request.server.db;
  const event = await getOnSaleEvent(db, request.params.id);
  const seats = event && (await getSeatCounts(db, event.id));
  if (!event || !seats) return notAvailable(request, reply);
  return renderPage(request, reply, {
    status: opts.status ?? 200,
    title: event.name,
    body: eventPage(event, seats, request.user, opts),
  });
}

/** Visitante → login voltando para a página do evento (não para a URL do POST). */
async function requireBuyer(request: FastifyRequest<{ Params: IdParams }>, reply: FastifyReply) {
  if (!request.user) {
    return reply.redirect(`/login?next=${encodeURIComponent(`/events/${request.params.id}`)}`, 302);
  }
  return requireParticipant(request, reply);
}

export const storefrontFeature: FeaturePlugin = async (app) => {
  app.get('/', async (request, reply) => {
    const events = await listOnSaleEvents(app.db);
    const seats = await getSeatCountsForEvents(app.db, events.map((e) => e.id));
    return renderPage(request, reply, {
      title: 'Vitrine',
      body: storefrontPage(events.map((event) => ({ event, seats: seats.get(event.id) }))),
    });
  });

  app.get<{ Params: IdParams }>('/events/:id', async (request, reply) => renderEvent(request, reply));

  // Quem cai aqui por GET (ex.: link antigo) volta para a página do evento.
  app.get<{ Params: IdParams }>('/events/:id/purchase', async (request, reply) =>
    reply.redirect(`/events/${encodeURIComponent(request.params.id)}`, 302),
  );

  app.post<{ Params: IdParams }>('/events/:id/purchase', { preHandler: requireBuyer }, async (request, reply) => {
    const user = request.user!;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const cardNumber = typeof body.cardNumber === 'string' ? body.cardNumber : '';
    const result = await purchaseTicket(app.db, {
      eventId: request.params.id,
      buyer: { userId: user.id, email: user.email },
      cardNumber,
      channel: 'storefront',
    });
    if (result.ok) {
      setFlash(reply, MSG.purchased(result.ticket.code));
      return reply.redirect('/me/tickets', 302);
    }
    switch (result.error) {
      case 'invalid_card':
        return renderEvent(request, reply, { status: 422, errors: [MSG.invalidCard], cardNumber });
      case 'sold_out':
        return renderEvent(request, reply, { status: 409, errors: [MSG.soldOut] });
      case 'event_not_available':
        return notAvailable(request, reply);
    }
  });

  app.get('/me/tickets', { preHandler: requireParticipant }, async (request, reply) => {
    const tickets = await listTicketsByUser(app.db, request.user!.id);
    return renderPage(request, reply, { title: 'Meus ingressos', body: myTicketsPage(tickets) });
  });
};
