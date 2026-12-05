// GET / — página inicial provisória (F03 substitui pela vitrine; mantenha /healthz).
// GET /healthz — usado pelo healthcheck do Compose: 200 se o app e o banco respondem.
import { html } from '../web/html.js';
import { renderPage } from '../web/layout.js';
import type { FeaturePlugin } from './types.js';

export const healthzRoute: FeaturePlugin = async (app) => {
  app.get('/healthz', async (_request, reply) => {
    try {
      await app.db.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
};

export const homeFeature: FeaturePlugin = async (app, opts) => {
  await healthzRoute(app, opts);
  app.get('/', async (request, reply) =>
    renderPage(request, reply, {
      title: 'Vitrine',
      body: html`<h1>Catraca</h1><p>Ingressos para shows em bar, workshops e meetups.</p><p>Nenhum evento à venda no momento.</p>`,
    }),
  );
};
