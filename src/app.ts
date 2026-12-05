// buildApp: monta o Fastify com plugins core (form, cookie, sessão, contas) e todas as
// features de src/features/index.ts. Não abre porta nem inicia workers (isso é do server.ts),
// então os testes usam `app.inject()` direto.
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { authRoutes } from './auth/routes.js';
import { installSessions } from './auth/sessions.js';
import type { Db } from './db/pool.js';
import { features } from './features/index.js';
import { html } from './web/html.js';
import { renderPage } from './web/layout.js';

export type BuildAppOptions = { db: Db; logger?: FastifyServerOptions['logger'] };

export async function buildApp({ db, logger = false }: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger,
    // O healthcheck do Compose chama /healthz a cada 2 s: não polui o log.
    logController: new LogController({ disableRequestLogging: (req) => req.url === '/healthz' }),
  });
  app.decorate('db', db);

  await app.register(formbody);
  await app.register(cookie);
  installSessions(app);

  app.setNotFoundHandler((request, reply) =>
    renderPage(request, reply, { status: 404, title: 'Não encontrado', body: html`<h1>Página não encontrada</h1>` }),
  );
  app.setErrorHandler((err: { statusCode?: number; message?: string }, request, reply) => {
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status === 500) request.log.error(err);
    return renderPage(request, reply, {
      status,
      title: status === 500 ? 'Falha interna' : 'Requisição inválida',
      body: status === 500 ? html`<h1>Algo deu errado</h1>` : html`<h1>Requisição inválida</h1>`,
    });
  });

  await app.register(authRoutes);
  for (const feature of features) await app.register(feature, { db });
  return app;
}
