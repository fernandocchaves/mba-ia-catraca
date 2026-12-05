// F04 — API de parceiros (contrato fixo do brief), sob o prefixo /api/partner:
//   GET  /api/partner/events                       → eventos à venda (F02) com vagas (seats, F01)
//   POST /api/partner/events/:eventId/purchases    → purchaseTicket (F03), canal 'partner'
//   GET  /api/partner/tickets/:ticketId            → getTicketById (F03), qualquer canal
// Sem cookies/sessão: autenticação só por `X-Api-Key` (onRequest, antes de tudo). Respostas JSON.
// Parser, erros e 404 ficam encapsulados neste plugin; as rotas web não são afetadas.
import type { FastifyInstance } from 'fastify';
import { toIsoWithOffset } from '../../domain/dates.js';
import { getSeatCountsForEvents } from '../../domain/seats.js';
import { listOnSaleEvents } from '../events/index.js';
import { getTicketById, purchaseTicket } from '../purchase/index.js';
import type { FeaturePlugin } from '../types.js';
import { requirePartnerKey } from './auth.js';
import { parsePurchaseBody } from './validation.js';

export const PARTNER_API_PREFIX = '/api/partner';

const INVALID_REQUEST = { error: 'invalid_request' } as const;

/** Item da listagem: exatamente estes campos (contrato fixo). */
export type PartnerEvent = { id: string; name: string; startsAt: string; priceCents: number; availableSeats: number };

async function partnerRoutes(api: FastifyInstance): Promise<void> {
  api.addHook('onRequest', requirePartnerKey);

  // Eventos publicados e não cancelados (F02), vagas pela fonte única (seats, F01).
  api.get('/events', async (): Promise<PartnerEvent[]> => {
    const events = await listOnSaleEvents(api.db);
    const seats = await getSeatCountsForEvents(api.db, events.map((e) => e.id));
    return events.map((e) => ({
      id: e.id,
      name: e.name,
      startsAt: toIsoWithOffset(e.startsAt),
      priceCents: e.priceCents,
      availableSeats: seats.get(e.id)?.available ?? 0,
    }));
  });

  // Ordem (depois da chave): 422 invalid_request → 404 event_not_available → 409 sold_out.
  // Vagas, lock e preço são de purchaseTicket (F03): nenhuma lógica própria de lotação aqui.
  api.post<{ Params: { eventId: string } }>('/events/:eventId/purchases', async (request, reply) => {
    const body = parsePurchaseBody(request.body);
    if (!body) return reply.code(422).send(INVALID_REQUEST);

    const result = await purchaseTicket(api.db, {
      eventId: request.params.eventId,
      buyer: { userId: null, email: body.buyerEmail },
      cardNumber: body.cardNumber,
      channel: 'partner',
    });
    if (!result.ok) {
      if (result.error === 'event_not_available') return reply.code(404).send({ error: 'event_not_available' });
      if (result.error === 'sold_out') return reply.code(409).send({ error: 'sold_out' });
      return reply.code(422).send(INVALID_REQUEST); // invalid_card: já barrado pela validação
    }
    const { ticket } = result;
    return reply.code(202).send({ ticketId: ticket.id, code: ticket.code, status: ticket.status });
  });

  // Ingresso de qualquer canal (vitrine ou API); check-in é informação à parte (não é status).
  api.get<{ Params: { ticketId: string } }>('/tickets/:ticketId', async (request, reply) => {
    const ticket = await getTicketById(api.db, request.params.ticketId);
    if (!ticket) return reply.code(404).send({ error: 'ticket_not_found' });
    return {
      ticketId: ticket.id,
      code: ticket.code,
      eventId: ticket.eventId,
      status: ticket.status,
      checkedIn: ticket.checkedInAt !== null,
    };
  });

  // Erros do parser (JSON malformado, corpo JSON vazio, content-type não suportado, corpo grande
  // demais) viram 422 invalid_request; o resto é 500 em JSON. Só vale para este plugin.
  api.setErrorHandler((err: { statusCode?: number }, request, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 400 && status < 500) return reply.code(422).send(INVALID_REQUEST);
    request.log.error(err);
    return reply.code(500).send({ error: 'internal_error' });
  });

  // Rota desconhecida sob o prefixo: JSON (depois da chave), não a página HTML do site.
  api.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }));
}

export const partnerApiFeature: FeaturePlugin = async (app) => {
  await app.register(partnerRoutes, { prefix: PARTNER_API_PREFIX });
};
