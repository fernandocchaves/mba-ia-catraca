// Worker do gateway simulado (P-F03-2). Aplica as respostas vencidas, persistidas no banco
// (`gateway_outcome`/`gateway_respond_at` gravados na compra), então sobrevive a restart do app.
// Só sai de `pending` e nunca toca ingresso de evento cancelado (R08, base de R11/F06).
// `declined` não ocupa vaga (seats), então a recusa libera a vaga automaticamente.
import type { Queryable } from '../../db/pool.js';
import type { Worker } from '../types.js';

export const GATEWAY_WORKER_INTERVAL_MS = 250;

/** Aplica as respostas com `gateway_respond_at <= now`. Devolve quantos ingressos mudaram. */
export async function processDueResponses(db: Queryable, now: Date = new Date()): Promise<number> {
  const result = await db.query(
    `UPDATE tickets t
        SET status = CASE t.gateway_outcome WHEN 'approved' THEN 'confirmed' ELSE 'declined' END,
            gateway_responded_at = now(), updated_at = now()
       FROM events e
      WHERE t.event_id = e.id
        AND t.status = 'pending'
        AND e.status <> 'cancelled'
        AND t.gateway_respond_at <= $1`,
    [now],
  );
  return result.rowCount ?? 0;
}

/** Laço de 250 ms sem sobreposição; iniciado por server.ts (lista `workers`), nunca por buildApp. */
export const gatewayWorker: Worker = {
  name: 'gateway',
  start: ({ db, log }) => {
    let running = false;
    let stopped = false;
    let current: Promise<void> = Promise.resolve();
    const tick = () => {
      if (running || stopped) return;
      running = true;
      current = processDueResponses(db)
        .then((n) => {
          if (n > 0) log.info(`gateway: ${n} resposta(s) aplicada(s)`);
        })
        .catch((err: Error) => log.warn(`gateway: ${err.message}`))
        .finally(() => {
          running = false;
        });
    };
    tick(); // no boot, aplica as respostas vencidas enquanto o app estava fora
    const timer = setInterval(tick, GATEWAY_WORKER_INTERVAL_MS);
    return async () => {
      stopped = true;
      clearInterval(timer);
      await current;
    };
  },
};
