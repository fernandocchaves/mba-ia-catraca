// Guardas de acesso (preHandlers do Fastify). Uso numa rota:
//   app.get('/org/events', { preHandler: requireOrganizer }, handler)
// ou para todas as rotas de um plugin:
//   app.addHook('preHandler', requireOrganizer)
// Rotas /org/* SEMPRE usam requireOrganizer (R13).
import type { FastifyReply, FastifyRequest } from 'fastify';
import { html } from '../web/html.js';
import { renderPage } from '../web/layout.js';

/** URL de login que volta para a página atual depois de entrar. */
export function loginUrlFor(request: FastifyRequest): string {
  return `/login?next=${encodeURIComponent(request.url)}`;
}

/** Visitante → 302 /login?next=…; participante → 403 sem nenhum dado de evento. */
export async function requireOrganizer(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return reply.redirect(loginUrlFor(request), 302);
  if (request.user.role !== 'organizer') {
    return renderPage(request, reply, {
      status: 403,
      title: 'Acesso restrito',
      body: html`<h1>Acesso restrito à área de organizador</h1><p><a href="/">Voltar à vitrine</a></p>`,
    });
  }
}

/** Visitante → 302 /login?next=…; organizador → 403. */
export async function requireParticipant(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return reply.redirect(loginUrlFor(request), 302);
  if (request.user.role !== 'participant') {
    return renderPage(request, reply, {
      status: 403,
      title: 'Acesso restrito',
      body: html`<h1>Apenas participantes compram ingressos</h1><p><a href="/org/events">Meus eventos</a></p>`,
    });
  }
}
