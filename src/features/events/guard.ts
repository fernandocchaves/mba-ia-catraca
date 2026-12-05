// Guarda de posse do evento (P-F02-3, R13). Toda rota /org/events/:id* — desta e de outras
// features — usa as duas guardas, nesta ordem:
//   app.post('/org/events/:id/checkin', { preHandler: [requireOrganizer, loadOwnedEvent] }, async (request, reply) => {
//     const event = request.ownedEvent!; ...
//   });
// Evento inexistente ou de outro organizador → 404 "Evento não encontrado" sem nenhum dado do
// evento; o handler da rota não roda (nada muda no banco).
import type { FastifyReply, FastifyRequest } from 'fastify';
import { html } from '../../web/html.js';
import { renderPage } from '../../web/layout.js';
import { getOwnedEvent, type EventRow } from './repository.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Evento do organizador logado, carregado por `loadOwnedEvent` (rotas /org/events/:id*). */
    ownedEvent?: EventRow;
  }
}

/** Página 404 genérica de evento: não ecoa id, nome nem números. */
export function eventNotFound(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return renderPage(request, reply, {
    status: 404,
    title: 'Evento não encontrado',
    body: html`<h1>Evento não encontrado</h1><p><a href="/org/events">Voltar para meus eventos</a></p>`,
  });
}

/** preHandler: exige `requireOrganizer` antes; coloca o evento em `request.ownedEvent` ou responde 404. */
export async function loadOwnedEvent(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user;
  const id = (request.params as { id?: string } | undefined)?.id;
  if (!user || user.role !== 'organizer' || !id) return eventNotFound(request, reply);
  const event = await getOwnedEvent(request.server.db, user.id, id);
  if (!event) return eventNotFound(request, reply);
  request.ownedEvent = event;
}
