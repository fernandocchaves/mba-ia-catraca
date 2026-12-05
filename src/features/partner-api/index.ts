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
import type { FeaturePlugin } from '../types.js';
import { requirePartnerKey } from './auth.js';

export const PARTNER_API_PREFIX = '/api/partner';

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

  // Rota desconhecida sob o prefixo: JSON (depois da chave), não a página HTML do site.
  api.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }));
}

export const partnerApiFeature: FeaturePlugin = async (app) => {
  await app.register(partnerRoutes, { prefix: PARTNER_API_PREFIX });
};
