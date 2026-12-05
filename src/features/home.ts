// GET /healthz — usado pelo healthcheck do Compose: 200 se o app e o banco respondem.
// (GET / é a vitrine de F03, em storefront/index.ts.)
import type { FeaturePlugin } from './types.js';

export const healthzFeature: FeaturePlugin = async (app) => {
  app.get('/healthz', async (_request, reply) => {
    try {
      await app.db.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
};
