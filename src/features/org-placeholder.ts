// GET /org/events mínimo e protegido, só para a guarda de organizador ser testável em F01.
// F02 substitui por src/features/events/ (remova este plugin de features/index.ts).
import { requireOrganizer } from '../auth/guards.js';
import { html } from '../web/html.js';
import { renderPage } from '../web/layout.js';
import type { FeaturePlugin } from './types.js';

export const orgPlaceholderFeature: FeaturePlugin = async (app) => {
  app.get('/org/events', { preHandler: requireOrganizer }, async (request, reply) =>
    renderPage(request, reply, { title: 'Meus eventos', body: html`<h1>Meus eventos</h1><p>Nenhum evento</p>` }),
  );
};
