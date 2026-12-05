// Entrypoint de produção: buildApp + listen + workers registrados em features/index.ts.
import { buildApp } from './app.js';
import { config } from './config.js';
import { createPool } from './db/pool.js';
import { workers } from './features/index.js';

const db = createPool(config.databaseUrl);
const app = await buildApp({ db, logger: { level: 'info' } });
await app.listen({ port: config.port, host: config.host });

const stops = workers.map((w) => {
  app.log.info(`worker ${w.name} iniciado`);
  return w.start({ db, log: app.log });
});

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info(`${signal} recebido, encerrando`);
  for (const stop of stops) await stop();
  await app.close();
  await db.end();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
