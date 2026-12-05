// F02 — Eventos do organizador: criação, edição, publicação e página de gestão (/org/events/:id).
// API pública para F03–F07 é reexportada aqui (repositório, registro de seções e guarda).
import { requireOrganizer } from '../../auth/guards.js';
import { html } from '../../web/html.js';
import { renderPage } from '../../web/layout.js';
import type { FeaturePlugin } from '../types.js';

export const eventsFeature: FeaturePlugin = async (app) => {
  app.get('/org/events', { preHandler: requireOrganizer }, async (request, reply) =>
    renderPage(request, reply, { title: 'Meus eventos', body: html`<h1>Meus eventos</h1><p>Nenhum evento</p>` }),
  );
};
